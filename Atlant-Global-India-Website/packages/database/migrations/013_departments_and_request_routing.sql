CREATE TABLE IF NOT EXISTS departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_departments_name_lower ON departments (lower(name));
CREATE INDEX IF NOT EXISTS idx_departments_status ON departments (status);

INSERT INTO departments (name)
SELECT MIN(BTRIM(department))
FROM users
WHERE department IS NOT NULL AND BTRIM(department) <> ''
GROUP BY lower(BTRIM(department))
ON CONFLICT DO NOTHING;

INSERT INTO departments (name) VALUES
  ('Sales'),
  ('Franchise Development'),
  ('Human Resources')
ON CONFLICT DO NOTHING;

INSERT INTO admin_roles (key, name, permissions, is_system)
VALUES (
  'employee',
  'Employee',
  '["requests.assigned.view","requests.assigned.edit","followups.view","followups.create","followups.edit","applications.assigned.view","reports.assigned.view"]'::jsonb,
  TRUE
)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES departments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS office_id UUID REFERENCES offices(id) ON DELETE SET NULL;

UPDATE users AS u
SET department_id = d.id
FROM departments AS d
WHERE u.department_id IS NULL
  AND u.department IS NOT NULL
  AND lower(BTRIM(u.department)) = lower(d.name);

ALTER TABLE quote_requests
  ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES departments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_office_id UUID REFERENCES offices(id) ON DELETE SET NULL;

ALTER TABLE contact_leads
  ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES departments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_office_id UUID REFERENCES offices(id) ON DELETE SET NULL;

ALTER TABLE career_applications
  ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES departments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_office_id UUID REFERENCES offices(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_user_id UUID REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS request_routing_rules (
  request_type TEXT PRIMARY KEY CHECK (request_type IN ('quote', 'franchise', 'job_application')),
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  office_id UUID REFERENCES offices(id) ON DELETE SET NULL,
  assignment_mode TEXT NOT NULL DEFAULT 'manual' CHECK (assignment_mode IN ('manual', 'automatic')),
  assignment_strategy TEXT NOT NULL DEFAULT 'least_workload'
    CHECK (assignment_strategy IN ('round_robin', 'least_workload', 'designated_employee')),
  eligible_user_ids UUID[] NOT NULL DEFAULT '{}',
  designated_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  last_assigned_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_request_routing_department
  ON request_routing_rules (department_id, active);

INSERT INTO request_routing_rules (request_type, department_id, assignment_mode)
SELECT defaults.request_type, departments.id, 'manual'
FROM (VALUES
  ('quote', 'Sales'),
  ('franchise', 'Franchise Development'),
  ('job_application', 'Human Resources')
) AS defaults(request_type, department_name)
JOIN departments ON lower(departments.name) = lower(defaults.department_name)
ON CONFLICT (request_type) DO NOTHING;

UPDATE quote_requests AS request
SET department_id = rule.department_id
FROM request_routing_rules AS rule
WHERE rule.request_type = 'quote' AND request.department_id IS NULL;

UPDATE contact_leads AS request
SET department_id = rule.department_id
FROM request_routing_rules AS rule
WHERE rule.request_type = 'franchise' AND request.department_id IS NULL;

UPDATE career_applications AS request
SET department_id = rule.department_id
FROM request_routing_rules AS rule
WHERE rule.request_type = 'job_application' AND request.department_id IS NULL;

CREATE TABLE IF NOT EXISTS request_assignment_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_type TEXT NOT NULL CHECK (request_type IN ('quote', 'franchise', 'job_application')),
  request_id TEXT NOT NULL,
  previous_department_id UUID REFERENCES departments(id) ON DELETE SET NULL,
  department_id UUID REFERENCES departments(id) ON DELETE SET NULL,
  previous_office_id UUID REFERENCES offices(id) ON DELETE SET NULL,
  office_id UUID REFERENCES offices(id) ON DELETE SET NULL,
  previous_assigned_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  assigned_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  changed_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  source TEXT NOT NULL CHECK (source IN ('manual', 'automatic', 'reassignment')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_request_assignment_history_request
  ON request_assignment_history (request_type, request_id, created_at);
CREATE INDEX IF NOT EXISTS idx_request_assignment_history_assignee
  ON request_assignment_history (assigned_user_id, created_at);

CREATE INDEX IF NOT EXISTS idx_users_department_office ON users (department_id, office_id);
CREATE INDEX IF NOT EXISTS idx_quote_requests_department_assignee
  ON quote_requests (department_id, assigned_user_id);
CREATE INDEX IF NOT EXISTS idx_contact_leads_department_assignee
  ON contact_leads (department_id, assigned_user_id);
CREATE INDEX IF NOT EXISTS idx_career_applications_department_assignee
  ON career_applications (department_id, assigned_user_id);
