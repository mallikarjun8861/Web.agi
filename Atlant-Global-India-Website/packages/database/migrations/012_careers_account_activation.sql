ALTER TABLE users
  ADD COLUMN IF NOT EXISTS careers_activated_at TIMESTAMPTZ;

ALTER TABLE admin_careers_sessions
  ALTER COLUMN access_token_id DROP NOT NULL;

ALTER TABLE admin_careers_sessions
  ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;
