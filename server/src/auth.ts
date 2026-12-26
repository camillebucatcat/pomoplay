import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import {
  authorizationCodeGrant,
  buildAuthorizationUrl,
  calculatePKCECodeChallenge,
  ClientSecretBasic,
  discovery,
  randomNonce,
  randomPKCECodeVerifier,
  randomState,
  type Configuration,
} from 'openid-client'
import type { Pool } from 'pg'
import { config, oidcConfigured } from './config.js'

const SESSION_LIFETIME_SECONDS = 60 * 60 * 24 * 30
const OIDC_TRANSACTION_LIFETIME_MS = 10 * 60 * 1000
const LOGIN_RATE_LIMIT = 10
const LOGIN_RATE_WINDOW_MS = 60_000
const sessionCookieName = config.isProduction
  ? '__Host-pomora_session'
  : 'pomora_session'

interface SessionUser {
  id: string
  email: string | null
  displayName: string | null
}

interface OidcClaims {
  sub?: string
  email?: string
  name?: string
}

const loginAttempts = new Map<string, { count: number; expiresAt: number }>()
let oidcConfigurationPromise: Promise<Configuration> | null = null

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function getSessionToken(request: FastifyRequest): string | null {
  const cookies = request.headers.cookie?.split(';') ?? []
  for (const cookie of cookies) {
    const [name, ...parts] = cookie.trim().split('=')
    if (name === sessionCookieName) return parts.join('=') || null
  }
  return null
}

export async function getAuthenticatedUser(
  pool: Pool,
  request: FastifyRequest,
): Promise<SessionUser | null> {
  const token = getSessionToken(request)
  if (!token) return null
  const result = await pool.query<SessionUser>(
    `SELECT users.id, users.email, users.display_name AS "displayName"
     FROM pomora_sessions AS sessions
     JOIN pomora_users AS users ON users.id = sessions.user_id
     WHERE sessions.token_hash = $1 AND sessions.expires_at > now()`,
    [hash(token)],
  )
  return result.rows[0] ?? null
}

export function requireSameOrigin(
  request: FastifyRequest,
  reply: FastifyReply,
): boolean {
  if (request.headers.origin === config.webOrigin) return true
  void reply.code(403).send({ error: 'Request origin is not allowed.' })
  return false
}

async function getOidcConfiguration(): Promise<Configuration> {
  if (!oidcConfigured) {
    throw new Error(
      'SSO is not configured. Set OIDC_ISSUER_URL, OIDC_CLIENT_ID, and OIDC_CLIENT_SECRET on the server.',
    )
  }
  if (!oidcConfigurationPromise) {
    const issuer = new URL(config.oidcIssuerUrl)
    if (config.isProduction && issuer.protocol !== 'https:') {
      throw new Error('The OIDC issuer must use HTTPS in production.')
    }
    oidcConfigurationPromise = discovery(
      issuer,
      config.oidcClientId,
      undefined,
      ClientSecretBasic(config.oidcClientSecret),
    ).catch((error: unknown) => {
      oidcConfigurationPromise = null
      throw error
    })
  }
  return oidcConfigurationPromise
}

function allowLoginStart(request: FastifyRequest): boolean {
  const now = Date.now()
  for (const [ip, entry] of loginAttempts) {
    if (entry.expiresAt <= now) loginAttempts.delete(ip)
  }
  const entry = loginAttempts.get(request.ip)
  if (!entry || entry.expiresAt <= now) {
    loginAttempts.set(request.ip, { count: 1, expiresAt: now + LOGIN_RATE_WINDOW_MS })
    return true
  }
  if (entry.count >= LOGIN_RATE_LIMIT) return false
  entry.count += 1
  return true
}

function setSessionCookie(reply: FastifyReply, token: string): void {
  const secure = config.isProduction ? '; Secure' : ''
  reply.header(
    'Set-Cookie',
    `${sessionCookieName}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_LIFETIME_SECONDS}${secure}`,
  )
}

function clearSessionCookie(reply: FastifyReply): void {
  const secure = config.isProduction ? '; Secure' : ''
  reply.header(
    'Set-Cookie',
    `${sessionCookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`,
  )
}

export function registerAuthRoutes(app: FastifyInstance, pool: Pool): void {
  app.get('/api/auth/status', async (request) => {
    const user = await getAuthenticatedUser(pool, request)
    return {
      configured: oidcConfigured,
      user: user
        ? { email: user.email, displayName: user.displayName }
        : null,
    }
  })

  app.get('/api/auth/login', async (request, reply) => {
    if (!allowLoginStart(request)) {
      return reply.code(429).send({ error: 'Too many sign-in attempts. Try again shortly.' })
    }

    try {
      const oidc = await getOidcConfiguration()
      const state = randomState()
      const nonce = randomNonce()
      const codeVerifier = randomPKCECodeVerifier()
      const codeChallenge = await calculatePKCECodeChallenge(codeVerifier)
      await pool.query(
        `INSERT INTO pomora_oidc_transactions
           (state_hash, nonce, code_verifier, expires_at)
         VALUES ($1, $2, $3, now() + interval '10 minutes')`,
        [hash(state), nonce, codeVerifier],
      )
      const authorizationUrl = buildAuthorizationUrl(oidc, {
        redirect_uri: config.oidcRedirectUri,
        scope: 'openid profile email',
        state,
        nonce,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
      })
      return reply.redirect(authorizationUrl.href)
    } catch (error) {
      request.log.error({ err: error }, 'Could not start OIDC sign-in')
      return reply.code(503).send({ error: 'SSO sign-in is unavailable. Check server configuration.' })
    }
  })

  app.get<{ Querystring: { state?: string; error?: string } }>(
    '/api/auth/callback',
    async (request, reply) => {
      if (request.query.error) {
        return reply.redirect(`${config.webOrigin}/?authError=sso`)
      }
      const state = request.query.state
      if (!state) return reply.redirect(`${config.webOrigin}/?authError=sso`)

      const transaction = await pool.query<{
        nonce: string
        code_verifier: string
      }>(
        `DELETE FROM pomora_oidc_transactions
         WHERE state_hash = $1 AND expires_at > now()
         RETURNING nonce, code_verifier`,
        [hash(state)],
      )
      const pending = transaction.rows[0]
      if (!pending) return reply.redirect(`${config.webOrigin}/?authError=sso`)

      try {
        const oidc = await getOidcConfiguration()
        const currentUrl = new URL(request.url, config.webOrigin)
        const tokens = await authorizationCodeGrant(oidc, currentUrl, {
          expectedState: state,
          expectedNonce: pending.nonce,
          pkceCodeVerifier: pending.code_verifier,
        })
        const claims = tokens.claims() as OidcClaims | undefined
        if (!claims || typeof claims.sub !== 'string' || !claims.sub) {
          throw new Error('The identity provider returned no subject claim.')
        }

        const issuer = config.oidcIssuerUrl
        const user = await pool.query<{ id: string }>(
          `INSERT INTO pomora_users (id, issuer, subject, email, display_name)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (issuer, subject) DO UPDATE
           SET email = EXCLUDED.email,
               display_name = EXCLUDED.display_name,
               updated_at = now()
           RETURNING id`,
          [
            randomUUID(),
            issuer,
            claims.sub,
            typeof claims.email === 'string' ? claims.email : null,
            typeof claims.name === 'string' ? claims.name : null,
          ],
        )
        const userId = user.rows[0]?.id
        if (!userId) throw new Error('Could not create the Pomora account.')

        const sessionToken = randomBytes(32).toString('base64url')
        await pool.query(
          `INSERT INTO pomora_sessions (token_hash, user_id, expires_at)
           VALUES ($1, $2, now() + ($3 * interval '1 second'))`,
          [hash(sessionToken), userId, SESSION_LIFETIME_SECONDS],
        )
        setSessionCookie(reply, sessionToken)
        return reply.redirect(config.webOrigin)
      } catch (error) {
        request.log.warn({ err: error }, 'OIDC sign-in failed')
        return reply.redirect(`${config.webOrigin}/?authError=sso`)
      }
    },
  )

  app.post('/api/auth/logout', async (request, reply) => {
    if (!requireSameOrigin(request, reply)) return
    const token = getSessionToken(request)
    if (token) {
      await pool.query('DELETE FROM pomora_sessions WHERE token_hash = $1', [hash(token)])
    }
    clearSessionCookie(reply)
    return reply.code(204).send()
  })
}
