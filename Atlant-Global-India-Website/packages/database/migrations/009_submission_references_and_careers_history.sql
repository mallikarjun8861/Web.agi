CREATE SEQUENCE IF NOT EXISTS career_application_reference_seq;
CREATE SEQUENCE IF NOT EXISTS quote_request_reference_seq;

ALTER TABLE career_applications
  ADD COLUMN IF NOT EXISTS reference_number TEXT,
  ADD COLUMN IF NOT EXISTS idempotency_key UUID,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT;

WITH numbered AS (
  SELECT id, created_at, row_number() OVER (ORDER BY created_at, id) AS sequence_number
  FROM career_applications
  WHERE reference_number IS NULL
)
UPDATE career_applications AS applications
SET reference_number = 'AGI-TA-' || to_char(numbered.created_at, 'YYYY') || '-' || lpad(numbered.sequence_number::TEXT, 6, '0')
FROM numbered
WHERE applications.id = numbered.id;

SELECT setval(
  'career_application_reference_seq',
  GREATEST(COALESCE((SELECT count(*) FROM career_applications), 0), 1),
  COALESCE((SELECT count(*) FROM career_applications), 0) > 0
);

ALTER TABLE career_applications
  ALTER COLUMN reference_number SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_career_applications_reference_number
  ON career_applications (reference_number);
CREATE UNIQUE INDEX IF NOT EXISTS idx_career_applications_idempotency_key
  ON career_applications (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS career_application_status_history (
  id SERIAL PRIMARY KEY,
  application_id UUID NOT NULL REFERENCES career_applications(id) ON DELETE CASCADE,
  changed_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_career_application_status_history_application
  ON career_application_status_history (application_id, created_at DESC);

ALTER TABLE quote_requests
  ADD COLUMN IF NOT EXISTS reference_number TEXT,
  ADD COLUMN IF NOT EXISTS idempotency_key UUID;

WITH numbered AS (
  SELECT id, created_at, row_number() OVER (ORDER BY created_at, id) AS sequence_number
  FROM quote_requests
  WHERE reference_number IS NULL
)
UPDATE quote_requests AS requests
SET reference_number = 'AGI-QT-' || to_char(numbered.created_at, 'YYYY') || '-' || lpad(numbered.sequence_number::TEXT, 5, '0')
FROM numbered
WHERE requests.id = numbered.id;

SELECT setval(
  'quote_request_reference_seq',
  GREATEST(COALESCE((SELECT count(*) FROM quote_requests), 0), 1),
  COALESCE((SELECT count(*) FROM quote_requests), 0) > 0
);

ALTER TABLE quote_requests
  ALTER COLUMN reference_number SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_quote_requests_reference_number
  ON quote_requests (reference_number);
CREATE UNIQUE INDEX IF NOT EXISTS idx_quote_requests_idempotency_key
  ON quote_requests (idempotency_key)
  WHERE idempotency_key IS NOT NULL;
