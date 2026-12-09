CREATE TABLE IF NOT EXISTS admin_careers_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  access_token_id UUID NOT NULL REFERENCES admin_access_tokens(id) ON DELETE CASCADE,
  session_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_admin_careers_sessions_user
  ON admin_careers_sessions (user_id, revoked_at, expires_at);
CREATE INDEX IF NOT EXISTS idx_admin_careers_sessions_token
  ON admin_careers_sessions (access_token_id, revoked_at);

CREATE TABLE IF NOT EXISTS admin_careers_login_attempts (
  client_hash TEXT PRIMARY KEY,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_careers_login_attempts_updated
  ON admin_careers_login_attempts (updated_at);
