import { Pool } from 'pg'
import { config } from './config.js'

export const pool = new Pool({
  connectionString: config.databaseUrl,
  ssl: config.isProduction ? { rejectUnauthorized: true } : undefined,
  max: 10,
  idleTimeoutMillis: 30_000,
})

export async function initializeDatabase(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS pomora_users (
      id UUID PRIMARY KEY,
      issuer TEXT NOT NULL,
      subject TEXT NOT NULL,
      email TEXT,
      display_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (issuer, subject)
    );

    CREATE TABLE IF NOT EXISTS pomora_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES pomora_users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS pomora_sessions_user_idx ON pomora_sessions(user_id);
    CREATE INDEX IF NOT EXISTS pomora_sessions_expiry_idx ON pomora_sessions(expires_at);

    CREATE TABLE IF NOT EXISTS pomora_oidc_transactions (
      state_hash TEXT PRIMARY KEY,
      nonce TEXT NOT NULL,
      code_verifier TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS pomora_oidc_expiry_idx ON pomora_oidc_transactions(expires_at);

    CREATE TABLE IF NOT EXISTS pomora_push_subscriptions (
      endpoint_hash TEXT PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES pomora_users(id) ON DELETE CASCADE,
      encrypted_subscription TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS pomora_push_user_idx ON pomora_push_subscriptions(user_id);

    CREATE TABLE IF NOT EXISTS pomora_push_jobs (
      session_id UUID PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES pomora_users(id) ON DELETE CASCADE,
      mode TEXT NOT NULL CHECK (mode IN ('focus', 'short', 'long')),
      due_at TIMESTAMPTZ NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'sending', 'sent', 'cancelled', 'failed')),
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS pomora_push_jobs_due_idx
      ON pomora_push_jobs(status, due_at);
    CREATE INDEX IF NOT EXISTS pomora_push_jobs_user_idx
      ON pomora_push_jobs(user_id);
  `)

  await pool.query(`
    UPDATE pomora_push_jobs
    SET status = 'pending', updated_at = now()
    WHERE status = 'sending'
  `)
  await pool.query(`
    DELETE FROM pomora_sessions WHERE expires_at <= now();
    DELETE FROM pomora_oidc_transactions WHERE expires_at <= now();
  `)
}
