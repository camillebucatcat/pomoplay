const isProduction = process.env.NODE_ENV === 'production'
const webOrigin = process.env.WEB_ORIGIN ?? 'http://127.0.0.1:5173'
const trustedProxy = process.env.TRUST_PROXY
  ?.split(',')
  .map((value) => value.trim())
  .filter(Boolean)

try {
  const parsedOrigin = new URL(webOrigin)
  if (parsedOrigin.origin !== webOrigin || !['http:', 'https:'].includes(parsedOrigin.protocol)) {
    throw new Error()
  }
} catch {
  throw new Error('WEB_ORIGIN must be an origin such as https://pomora.example.')
}

if (isProduction && !webOrigin.startsWith('https://')) {
  throw new Error('WEB_ORIGIN must use HTTPS in production.')
}

const port = Number(process.env.PORT ?? 3000)
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error('PORT must be a valid TCP port.')
}

export const config = {
  port,
  isProduction,
  webOrigin,
  trustedProxy,
  databaseUrl: process.env.DATABASE_URL ?? '',
  oidcIssuerUrl: process.env.OIDC_ISSUER_URL ?? '',
  oidcClientId: process.env.OIDC_CLIENT_ID ?? '',
  oidcClientSecret: process.env.OIDC_CLIENT_SECRET ?? '',
  oidcRedirectUri:
    process.env.OIDC_REDIRECT_URI ?? `${webOrigin}/api/auth/callback`,
  vapidPublicKey: process.env.VAPID_PUBLIC_KEY ?? '',
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY ?? '',
  vapidSubject: process.env.VAPID_SUBJECT ?? '',
  pushSubscriptionEncryptionKey:
    process.env.PUSH_SUBSCRIPTION_ENCRYPTION_KEY ?? '',
}

if (!config.databaseUrl) {
  throw new Error('DATABASE_URL is required to start the push backend.')
}

export const oidcConfigured = Boolean(
  config.oidcIssuerUrl && config.oidcClientId && config.oidcClientSecret,
)

export const vapidConfigured = Boolean(
  config.vapidPublicKey && config.vapidPrivateKey && config.vapidSubject,
)
