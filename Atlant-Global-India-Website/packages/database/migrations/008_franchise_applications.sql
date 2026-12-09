ALTER TABLE quote_requests
  ADD COLUMN IF NOT EXISTS gstin TEXT;

UPDATE contact_leads
SET source = 'franchise-application',
    subject = 'Franchise Application',
    service_interest = 'Franchise Application',
    business_details = (COALESCE(business_details, '{}'::jsonb) - 'interest') ||
      jsonb_build_object('interestedInFranchise', 'Yes')
WHERE source = 'business-page' OR subject = 'Partnership Enquiry';

ALTER TABLE lead_follow_ups
  DROP CONSTRAINT IF EXISTS lead_follow_ups_lead_type_check;
UPDATE lead_follow_ups SET lead_type = 'franchise' WHERE lead_type = 'partnership';
ALTER TABLE lead_follow_ups
  ADD CONSTRAINT lead_follow_ups_lead_type_check CHECK (lead_type IN ('shipping', 'franchise'));

ALTER TABLE lead_interactions
  DROP CONSTRAINT IF EXISTS lead_interactions_lead_type_check;
UPDATE lead_interactions SET lead_type = 'franchise' WHERE lead_type = 'partnership';
ALTER TABLE lead_interactions
  ADD CONSTRAINT lead_interactions_lead_type_check CHECK (lead_type IN ('shipping', 'franchise'));

ALTER TABLE lead_score_history
  DROP CONSTRAINT IF EXISTS lead_score_history_lead_type_check;
UPDATE lead_score_history SET lead_type = 'franchise' WHERE lead_type = 'partnership';
ALTER TABLE lead_score_history
  ADD CONSTRAINT lead_score_history_lead_type_check CHECK (lead_type IN ('shipping', 'franchise'));

UPDATE admin_notifications
SET type = 'new_franchise_lead',
    title = 'New franchise application',
    entity_type = 'franchise'
WHERE type = 'new_partnership_lead' OR entity_type = 'partnership';

UPDATE activity_logs
SET entity_type = 'franchise',
    description = REPLACE(description, 'partnership enquiry', 'franchise application')
WHERE entity_type = 'partnership' OR description ILIKE '%partnership enquiry%';

UPDATE admin_settings
SET value = (value - 'partnership') ||
  jsonb_build_object('franchise', COALESCE(value->'franchise', value->'partnership'))
WHERE key = 'lead_score_weights' AND value ? 'partnership';

UPDATE admin_settings
SET value = jsonb_set(
  value,
  ARRAY['pages', '/business'],
  COALESCE(value->'pages'->'/business', '{}'::jsonb) ||
    jsonb_build_object(
      'title', 'Start a Courier Franchise | Atlant Global India',
      'description', 'Apply to start a courier and logistics franchise with Atlant Global India. Share your experience, location and availability.'
    ),
  TRUE
)
WHERE key = 'website_seo_metadata' AND jsonb_typeof(value->'pages') = 'object';

UPDATE admin_settings
SET value = jsonb_set(
  value,
  ARRAY['pages', '/opportunities'],
  COALESCE(value->'pages'->'/opportunities', '{}'::jsonb) ||
    jsonb_build_object(
      'title', 'Careers & Franchise Opportunities | Atlant Global India',
      'description', 'Explore careers or apply to start a courier and logistics franchise with Atlant Global India.'
    ),
  TRUE
)
WHERE key = 'website_seo_metadata' AND jsonb_typeof(value->'pages') = 'object';

UPDATE admin_roles
SET permissions = (
  SELECT COALESCE(jsonb_agg(permission), '[]'::jsonb)
  FROM jsonb_array_elements_text(admin_roles.permissions) AS role_permissions(permission)
  WHERE permission NOT LIKE 'partnership.%'
)
WHERE jsonb_typeof(permissions) = 'array';
