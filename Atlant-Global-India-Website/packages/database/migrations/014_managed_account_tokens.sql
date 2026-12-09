ALTER TABLE admin_access_tokens
  ADD COLUMN IF NOT EXISTS purpose TEXT NOT NULL DEFAULT 'api_access',
  ADD COLUMN IF NOT EXISTS recipient_role TEXT NOT NULL DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS used_at TIMESTAMPTZ;

UPDATE admin_access_tokens AS token
SET recipient_role = COALESCE(account.role::TEXT, 'unknown')
  || ':'
  || COALESCE(account.admin_role_key, 'unknown')
FROM users AS account
WHERE token.user_id = account.id
  AND token.recipient_role = 'unknown';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'admin_access_tokens_purpose_check'
  ) THEN
    ALTER TABLE admin_access_tokens
      ADD CONSTRAINT admin_access_tokens_purpose_check
      CHECK (purpose IN ('api_access', 'account_activation', 'password_reset', 'temporary_access'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_admin_access_tokens_purpose_status
  ON admin_access_tokens (purpose, used_at, revoked_at, expires_at);
