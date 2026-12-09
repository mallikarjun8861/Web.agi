CREATE TABLE IF NOT EXISTS admin_roles (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO admin_roles (key, name, permissions, is_system) VALUES
  ('super_admin', 'Super Admin', '["*"]'::jsonb, TRUE),
  ('administrator', 'Administrator', '["dashboard.view","notifications.view","notifications.read","shipping.view","shipping.edit","shipping.assign","quotations.view","quotations.manage","quotations.assign","franchise.view","franchise.edit","franchise.assign","partnership.view","partnership.edit","partnership.assign","contact.view","contact.respond","contact.assign","followups.view","followups.create","followups.edit","careers.view","applications.view","applications.edit","reports.view","audit.view"]'::jsonb, TRUE),
  ('hr_manager', 'HR Manager', '["dashboard.view","notifications.view","notifications.read","careers.view","careers.create","careers.edit","careers.publish","careers.close","applications.view","applications.edit","applications.shortlist","applications.reject","applications.export","reports.view"]'::jsonb, TRUE),
  ('hr_executive', 'HR Executive', '["dashboard.view","notifications.view","notifications.read","careers.view","applications.view","applications.edit","applications.shortlist","applications.reject"]'::jsonb, TRUE),
  ('sales_manager', 'Sales Manager', '["dashboard.view","notifications.view","notifications.read","shipping.view","shipping.edit","shipping.assign","shipping.export","quotations.view","quotations.manage","quotations.assign","quotations.export","franchise.view","franchise.edit","franchise.approve","franchise.assign","partnership.view","partnership.edit","partnership.approve","partnership.assign","contact.view","contact.respond","contact.assign","followups.view","followups.create","followups.edit","followups.assign","reports.view","reports.export"]'::jsonb, TRUE)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS admin_role_key TEXT REFERENCES admin_roles(key) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_super_admin BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS employee_id TEXT,
  ADD COLUMN IF NOT EXISTS department TEXT,
  ADD COLUMN IF NOT EXISTS designation TEXT,
  ADD COLUMN IF NOT EXISTS mobile TEXT,
  ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;

UPDATE users
SET admin_role_key = CASE
  WHEN role = 'admin' THEN 'administrator'
  WHEN role = 'staff' THEN 'sales_manager'
  ELSE admin_role_key
END
WHERE admin_role_key IS NULL AND role IN ('admin', 'staff');

CREATE INDEX IF NOT EXISTS idx_users_admin_role ON users (admin_role_key);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_employee_id
  ON users (employee_id) WHERE employee_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_single_super_admin
  ON users (is_super_admin) WHERE is_super_admin = TRUE;
