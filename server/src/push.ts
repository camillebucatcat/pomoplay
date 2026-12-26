import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import webPush, { type WebPushError } from 'web-push'
import type { Pool } from 'pg'
import { config, vapidConfigured } from './config.js'
import { getAuthenticatedUser, requireSameOrigin } from './auth.js'

type SessionMode = 'focus' | 'short' | 'long'

interface SubscriptionInput {
  endpoint: string
  keys: {
    p256dh: string
    auth: string
  }
}

interface TimerInput {
  sessionId: string
  mode: SessionMode
  dueAt: number
}

interface PushJob {
  session_id: string
  user_id: string
  mode: SessionMode
  attempts: number
}

interface StoredSubscription {
  endpoint_hash: string
  encrypted_subscription: string
  user_id: string
}

const SESSION_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const MAX_SCHEDULE_AHEAD_MS = 365 * 24 * 60 * 60 * 1000
const MAX_SCHEDULE_REQUEST_LAG_MS = 15_000
const MAX_PUSH_ATTEMPTS = 5

const SESSION_MESSAGES: Record<SessionMode, { title: string; body: string }> = {
  focus: {
    title: 'Focus Complete',
    body: 'Your focus session is complete! Time for a break.',
  },
  short: {
    title: 'Short Break Complete',
    body: 'Your short break is over. Ready to focus again?',
  },
  long: {
    title: 'Long Break Complete',
    body: "Your long break is over. Let's get back to it!",
  },
}

const subscriptionEncryptionKey = (() => {
  if (!vapidConfigured) return null
  const encoded = config.pushSubscriptionEncryptionKey
  if (!/^[A-Za-z0-9+/]{43}=$/.test(encoded)) {
    throw new Error(
      'PUSH_SUBSCRIPTION_ENCRYPTION_KEY must be a base64-encoded 32-byte key when Web Push is configured.',
    )
  }
  const key = Buffer.from(encoded, 'base64')
  if (key.length !== 32) {
    throw new Error(
      'PUSH_SUBSCRIPTION_ENCRYPTION_KEY must decode to exactly 32 bytes.',
    )
  }
  return key
})()

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isMode(value: unknown): value is SessionMode {
  return value === 'focus' || value === 'short' || value === 'long'
}

function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048) return false
  try {
    const url = new URL(value)
    const host = url.hostname.toLowerCase()
    return url.protocol === 'https:' && (
      host === 'fcm.googleapis.com' ||
      host === 'web.push.apple.com' ||
      host.endsWith('.push.services.mozilla.com') ||
      host.endsWith('.notify.windows.com')
    )
  } catch {
    return false
  }
}

function parseSubscription(value: unknown): SubscriptionInput | null {
  if (!isRecord(value) || !isRecord(value.keys)) return null
  const { endpoint, keys } = value
  if (
    !isPushEndpoint(endpoint) ||
    typeof keys.p256dh !== 'string' ||
    !/^[A-Za-z0-9_-]{40,200}$/.test(keys.p256dh) ||
    typeof keys.auth !== 'string' ||
    !/^[A-Za-z0-9_-]{16,100}$/.test(keys.auth)
  ) {
    return null
  }
  return {
    endpoint,
    keys: { p256dh: keys.p256dh, auth: keys.auth },
  }
}

function hashEndpoint(endpoint: string): string {
  return createHash('sha256').update(endpoint).digest('hex')
}

function encryptSubscription(subscription: SubscriptionInput): string {
  if (!subscriptionEncryptionKey) {
    throw new Error('Push subscription encryption is not configured.')
  }
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', subscriptionEncryptionKey, iv)
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(subscription), 'utf8'),
    cipher.final(),
  ])
  return [
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    encrypted.toString('base64url'),
  ].join('.')
}

function decryptSubscription(value: string): SubscriptionInput {
  if (!subscriptionEncryptionKey) {
    throw new Error('Push subscription encryption is not configured.')
  }
  const [encodedIv, encodedTag, encodedData, ...extra] = value.split('.')
  if (!encodedIv || !encodedTag || !encodedData || extra.length) {
    throw new Error('Stored push subscription has an invalid encrypted format.')
  }
  const decipher = createDecipheriv(
    'aes-256-gcm',
    subscriptionEncryptionKey,
    Buffer.from(encodedIv, 'base64url'),
  )
  decipher.setAuthTag(Buffer.from(encodedTag, 'base64url'))
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(encodedData, 'base64url')),
    decipher.final(),
  ]).toString('utf8')
  const parsed: unknown = JSON.parse(plaintext)
  const subscription = parseSubscription(parsed)
  if (!subscription) {
    throw new Error('Stored push subscription failed validation.')
  }
  return subscription
}

function isTimerInput(value: unknown): value is TimerInput {
  return (
    isRecord(value) &&
    typeof value.sessionId === 'string' &&
    SESSION_ID_PATTERN.test(value.sessionId) &&
    isMode(value.mode) &&
    typeof value.dueAt === 'number' &&
    Number.isSafeInteger(value.dueAt)
  )
}

function isExpiredSubscriptionError(error: unknown): error is WebPushError {
  return (
    typeof error === 'object' &&
    error !== null &&
    'statusCode' in error &&
    typeof error.statusCode === 'number' &&
    (error.statusCode === 404 || error.statusCode === 410)
  )
}

async function getUserId(
  pool: Pool,
  request: FastifyRequest,
): Promise<string | null> {
  const user = await getAuthenticatedUser(pool, request)
  return user?.id ?? null
}

export function registerPushRoutes(app: FastifyInstance, pool: Pool): void {
  if (vapidConfigured) {
    webPush.setVapidDetails(
      config.vapidSubject,
      config.vapidPublicKey,
      config.vapidPrivateKey,
    )
  }

  app.get('/api/push/config', async () => ({
    configured: vapidConfigured,
    publicKey: vapidConfigured ? config.vapidPublicKey : null,
  }))

  app.get('/api/push/status', async (request, reply) => {
    const userId = await getUserId(pool, request)
    if (!userId) return reply.code(401).send({ error: 'Sign in to manage push notifications.' })
    const result = await pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM pomora_push_subscriptions WHERE user_id = $1',
      [userId],
    )
    return {
      configured: vapidConfigured,
      subscriptionCount: Number(result.rows[0]?.count ?? 0),
    }
  })

  app.post('/api/push/subscriptions/check', async (request, reply) => {
    if (!requireSameOrigin(request, reply)) return
    const userId = await getUserId(pool, request)
    if (!userId) return reply.code(401).send({ error: 'Sign in to manage push notifications.' })
    const body = parseSubscription(request.body)
    if (!body) return reply.code(400).send({ error: 'Invalid push subscription.' })
    const result = await pool.query(
      `SELECT 1 FROM pomora_push_subscriptions
       WHERE user_id = $1 AND endpoint_hash = $2`,
      [userId, hashEndpoint(body.endpoint)],
    )
    return { registered: result.rowCount === 1 }
  })

  app.post('/api/push/subscriptions', async (request, reply) => {
    if (!requireSameOrigin(request, reply)) return
    if (!vapidConfigured) {
      return reply.code(503).send({ error: 'Push delivery is not configured on this server.' })
    }
    const userId = await getUserId(pool, request)
    if (!userId) return reply.code(401).send({ error: 'Sign in to enable push notifications.' })
    const subscription = parseSubscription(request.body)
    if (!subscription) return reply.code(400).send({ error: 'Invalid push subscription.' })

    await pool.query(
      `INSERT INTO pomora_push_subscriptions
         (endpoint_hash, user_id, encrypted_subscription)
       VALUES ($1, $2, $3)
       ON CONFLICT (endpoint_hash) DO UPDATE
       SET user_id = EXCLUDED.user_id,
           encrypted_subscription = EXCLUDED.encrypted_subscription,
           updated_at = now()`,
      [
        hashEndpoint(subscription.endpoint),
        userId,
        encryptSubscription(subscription),
      ],
    )
    return reply.code(204).send()
  })

  app.delete('/api/push/subscriptions', async (request, reply) => {
    if (!requireSameOrigin(request, reply)) return
    const userId = await getUserId(pool, request)
    if (!userId) return reply.code(401).send({ error: 'Sign in to manage push notifications.' })
    const subscription = parseSubscription(request.body)
    if (!subscription) return reply.code(400).send({ error: 'Invalid push subscription.' })
    await pool.query(
      'DELETE FROM pomora_push_subscriptions WHERE user_id = $1 AND endpoint_hash = $2',
      [userId, hashEndpoint(subscription.endpoint)],
    )
    return reply.code(204).send()
  })

  app.post('/api/timers', async (request, reply) => {
    if (!requireSameOrigin(request, reply)) return
    if (!vapidConfigured) {
      return reply.code(503).send({ error: 'Push delivery is not configured on this server.' })
    }
    const userId = await getUserId(pool, request)
    if (!userId) return reply.code(401).send({ error: 'Sign in to schedule background notifications.' })
    if (!isTimerInput(request.body)) {
      return reply.code(400).send({ error: 'Invalid timer schedule.' })
    }

    const now = Date.now()
    if (
      request.body.dueAt < now - MAX_SCHEDULE_REQUEST_LAG_MS ||
      request.body.dueAt > now + MAX_SCHEDULE_AHEAD_MS
    ) {
      return reply.code(400).send({ error: 'Timer schedule is outside the allowed time range.' })
    }
    const subscriptions = await pool.query(
      'SELECT 1 FROM pomora_push_subscriptions WHERE user_id = $1 LIMIT 1',
      [userId],
    )
    if (!subscriptions.rowCount) return { scheduled: false }

    const result = await pool.query(
      `INSERT INTO pomora_push_jobs (session_id, user_id, mode, due_at, status)
       VALUES ($1, $2, $3, to_timestamp($4 / 1000.0), 'pending')
       ON CONFLICT (session_id) DO UPDATE
       SET mode = EXCLUDED.mode,
           due_at = EXCLUDED.due_at,
           status = 'pending',
           attempts = 0,
           last_error = NULL,
           updated_at = now()
       WHERE pomora_push_jobs.user_id = EXCLUDED.user_id
         AND pomora_push_jobs.status IN ('pending', 'cancelled')
       RETURNING session_id`,
      [request.body.sessionId, userId, request.body.mode, request.body.dueAt],
    )
    if (!result.rowCount) {
      return reply.code(409).send({ error: 'That timer session has already been completed.' })
    }
    return { scheduled: true }
  })

  app.delete<{ Params: { sessionId: string } }>(
    '/api/timers/:sessionId',
    async (request, reply) => {
      if (!requireSameOrigin(request, reply)) return
      const userId = await getUserId(pool, request)
      if (!userId) return reply.code(401).send({ error: 'Sign in to manage timer notifications.' })
      if (!SESSION_ID_PATTERN.test(request.params.sessionId)) {
        return reply.code(400).send({ error: 'Invalid timer session.' })
      }
      await pool.query(
        `UPDATE pomora_push_jobs
         SET status = 'cancelled', updated_at = now()
         WHERE session_id = $1 AND user_id = $2 AND status = 'pending'`,
        [request.params.sessionId, userId],
      )
      return reply.code(204).send()
    },
  )

  app.post<{ Params: { sessionId: string } }>(
    '/api/timers/:sessionId/complete',
    async (request, reply) => {
      if (!requireSameOrigin(request, reply)) return
      const userId = await getUserId(pool, request)
      if (!userId) return reply.code(401).send({ error: 'Sign in to send timer notifications.' })
      if (!SESSION_ID_PATTERN.test(request.params.sessionId)) {
        return reply.code(400).send({ error: 'Invalid timer session.' })
      }
      const result = await pool.query(
        `UPDATE pomora_push_jobs
         SET due_at = now(), updated_at = now()
         WHERE session_id = $1 AND user_id = $2 AND status = 'pending'
           AND due_at <= now() + interval '2 seconds'
         RETURNING session_id`,
        [request.params.sessionId, userId],
      )
      if (result.rowCount) return { accepted: true }

      const existing = await pool.query<{ status: string }>(
        `SELECT status FROM pomora_push_jobs
         WHERE session_id = $1 AND user_id = $2`,
        [request.params.sessionId, userId],
      )
      if (existing.rows[0]?.status === 'sent' || existing.rows[0]?.status === 'sending') {
        return { accepted: true }
      }
      return reply.code(409).send({
        error: 'The timer has not reached its scheduled completion time.',
      })
    },
  )
}

export class PushDispatcher {
  private interval: NodeJS.Timeout | null = null
  private running = false

  constructor(
    private readonly pool: Pool,
    private readonly log: FastifyInstance['log'],
  ) {}

  start(): void {
    if (!vapidConfigured || this.interval) return
    this.interval = setInterval(() => {
      void this.dispatchDueJobs().catch((error: unknown) => {
        this.log.error({ err: error }, 'Push dispatcher failed')
      })
    }, 1000)
    this.interval.unref()
    void this.dispatchDueJobs().catch((error: unknown) => {
      this.log.error({ err: error }, 'Initial push dispatch failed')
    })
  }

  stop(): void {
    if (this.interval) clearInterval(this.interval)
    this.interval = null
  }

  private async dispatchDueJobs(): Promise<void> {
    if (this.running || !vapidConfigured) return
    this.running = true
    try {
      const jobs = await this.pool.query<PushJob>(
        `WITH due AS (
           SELECT session_id
           FROM pomora_push_jobs
           WHERE status = 'pending' AND due_at <= now()
           ORDER BY due_at
           FOR UPDATE SKIP LOCKED
           LIMIT 25
         )
         UPDATE pomora_push_jobs AS jobs
         SET status = 'sending', attempts = jobs.attempts + 1, updated_at = now()
         FROM due
         WHERE jobs.session_id = due.session_id
         RETURNING jobs.session_id, jobs.user_id, jobs.mode, jobs.attempts`,
      )
      await Promise.all(jobs.rows.map((job) => this.deliverJob(job)))
    } finally {
      this.running = false
    }
  }

  private async deliverJob(job: PushJob): Promise<void> {
    const subscriptions = await this.pool.query<StoredSubscription>(
      `SELECT endpoint_hash, encrypted_subscription, user_id
       FROM pomora_push_subscriptions WHERE user_id = $1`,
      [job.user_id],
    )
    const message = SESSION_MESSAGES[job.mode]
    const payload = JSON.stringify({
      notificationId: job.session_id,
      mode: job.mode,
      title: `Pomora · ${message.title}`,
      body: message.body,
    })
    const results = await Promise.allSettled(
      subscriptions.rows.map(async (subscription) => {
        try {
          const stored = decryptSubscription(subscription.encrypted_subscription)
          await webPush.sendNotification(
            {
              endpoint: stored.endpoint,
              keys: stored.keys,
            },
            payload,
            { TTL: 300, urgency: 'high' },
          )
        } catch (error) {
          if (isExpiredSubscriptionError(error)) {
            await this.pool.query(
              'DELETE FROM pomora_push_subscriptions WHERE endpoint_hash = $1 AND user_id = $2',
              [subscription.endpoint_hash, job.user_id],
            )
            return
          }
          throw error
        }
      }),
    )
    const failures = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    )

    if (failures.length && job.attempts < MAX_PUSH_ATTEMPTS) {
      const delaySeconds = Math.min(300, 15 * 2 ** (job.attempts - 1))
      await this.pool.query(
        `UPDATE pomora_push_jobs
         SET status = 'pending',
             due_at = now() + ($2 * interval '1 second'),
             last_error = $3,
             updated_at = now()
         WHERE session_id = $1 AND status = 'sending'`,
        [job.session_id, delaySeconds, String(failures[0]?.reason).slice(0, 500)],
      )
      return
    }

    await this.pool.query(
      `UPDATE pomora_push_jobs
       SET status = $2, last_error = $3, updated_at = now()
       WHERE session_id = $1 AND status = 'sending'`,
      [
        job.session_id,
        failures.length ? 'failed' : 'sent',
        failures.length ? String(failures[0]?.reason).slice(0, 500) : null,
      ],
    )
    if (failures.length) {
      this.log.error(
        { sessionId: job.session_id, error: failures[0]?.reason },
        'Could not deliver a push notification after retries',
      )
    }
  }
}
