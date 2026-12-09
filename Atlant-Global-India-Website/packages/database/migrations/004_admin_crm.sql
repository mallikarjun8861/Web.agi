ALTER TABLE contact_leads
  ADD COLUMN IF NOT EXISTS business_details JSONB,
  ADD COLUMN IF NOT EXISTS crm_status TEXT NOT NULL DEFAULT 'New',
  ADD COLUMN IF NOT EXISTS lead_score INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS lead_priority TEXT NOT NULL DEFAULT 'Cold',
  ADD COLUMN IF NOT EXISTS assigned_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS estimated_business_value INTEGER,
  ADD COLUMN IF NOT EXISTS last_contacted_at TIMESTAMPTZ;

ALTER TABLE quote_requests
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'website',
  ADD COLUMN IF NOT EXISTS pickup_location TEXT,
  ADD COLUMN IF NOT EXISTS delivery_location TEXT,
  ADD COLUMN IF NOT EXISTS shipment_weight TEXT,
  ADD COLUMN IF NOT EXISTS shipment_dimensions TEXT,
  ADD COLUMN IF NOT EXISTS shipment_frequency TEXT,
  ADD COLUMN IF NOT EXISTS monthly_shipment_volume TEXT,
  ADD COLUMN IF NOT EXISTS crm_status TEXT NOT NULL DEFAULT 'New',
  ADD COLUMN IF NOT EXISTS lead_score INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS lead_priority TEXT NOT NULL DEFAULT 'Cold',
  ADD COLUMN IF NOT EXISTS assigned_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS estimated_business_value INTEGER,
  ADD COLUMN IF NOT EXISTS last_contacted_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_contact_leads_crm_status ON contact_leads (crm_status);
CREATE INDEX IF NOT EXISTS idx_contact_leads_score ON contact_leads (lead_score);
CREATE INDEX IF NOT EXISTS idx_contact_leads_created_at ON contact_leads (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_quote_requests_crm_status ON quote_requests (crm_status);
CREATE INDEX IF NOT EXISTS idx_quote_requests_score ON quote_requests (lead_score);
CREATE INDEX IF NOT EXISTS idx_quote_requests_created_at ON quote_requests (created_at DESC);

CREATE TABLE IF NOT EXISTS lead_follow_ups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_type TEXT NOT NULL CHECK (lead_type IN ('shipping', 'partnership')),
  lead_id TEXT NOT NULL,
  assigned_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  due_at TIMESTAMPTZ NOT NULL,
  remarks TEXT,
  completed_at TIMESTAMPTZ,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lead_follow_ups_due_at ON lead_follow_ups (due_at);
CREATE INDEX IF NOT EXISTS idx_lead_follow_ups_lead ON lead_follow_ups (lead_type, lead_id);
CREATE INDEX IF NOT EXISTS idx_lead_follow_ups_assignee ON lead_follow_ups (assigned_user_id);

CREATE TABLE IF NOT EXISTS lead_interactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_type TEXT NOT NULL CHECK (lead_type IN ('shipping', 'partnership')),
  lead_id TEXT NOT NULL,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lead_interactions_lead ON lead_interactions (lead_type, lead_id, created_at DESC);

CREATE TABLE IF NOT EXISTS lead_score_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_type TEXT NOT NULL CHECK (lead_type IN ('shipping', 'partnership')),
  lead_id TEXT NOT NULL,
  score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 100),
  priority TEXT NOT NULL CHECK (priority IN ('Hot', 'Warm', 'Cold')),
  breakdown JSONB NOT NULL,
  override_reason TEXT,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lead_score_history_lead ON lead_score_history (lead_type, lead_id, created_at DESC);

CREATE TABLE IF NOT EXISTS offices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_code TEXT UNIQUE,
  name TEXT NOT NULL,
  franchisee TEXT,
  address TEXT NOT NULL,
  state TEXT NOT NULL,
  city TEXT NOT NULL,
  area TEXT NOT NULL,
  pincode TEXT NOT NULL,
  phone TEXT,
  landline TEXT,
  email TEXT,
  map_link TEXT,
  business_hours TEXT,
  latitude TEXT,
  longitude TEXT,
  published BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_offices_visibility ON offices (published);
CREATE INDEX IF NOT EXISTS idx_offices_location ON offices (state, city, area, pincode);

CREATE TABLE IF NOT EXISTS admin_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  entity_type TEXT,
  entity_id TEXT,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_notifications_user ON admin_notifications (user_id, read_at, created_at DESC);

CREATE TABLE IF NOT EXISTS admin_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE career_applications
  ADD COLUMN IF NOT EXISTS interview_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS interview_notes TEXT;
