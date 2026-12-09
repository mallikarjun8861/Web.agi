ALTER TABLE activity_logs
  ADD COLUMN IF NOT EXISTS result TEXT NOT NULL DEFAULT 'success';

CREATE TABLE IF NOT EXISTS website_error_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category TEXT NOT NULL,
  status_code INTEGER,
  message TEXT NOT NULL,
  route TEXT NOT NULL,
  severity TEXT NOT NULL,
  request_id TEXT,
  resolved_at TIMESTAMPTZ,
  resolved_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  resolution TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_website_error_logs_created
  ON website_error_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_website_error_logs_severity_resolved
  ON website_error_logs (severity, resolved_at, created_at DESC);
