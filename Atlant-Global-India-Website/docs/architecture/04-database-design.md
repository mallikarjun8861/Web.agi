# 04 - Database Design

## Database configuration

PostgreSQL is used through `DATABASE_URL` or `POSTGRES_URL`. The schema is centralized in [schema/index.ts](../../packages/database/src/schema/index.ts:1), migrations are in [packages/database/migrations](../../packages/database/migrations), and the connection pool is configured in [packages/database/src/index.ts](../../packages/database/src/index.ts:1).

## Core tables

| Group | Tables |
|---|---|
| Identity/RBAC | `users`, `admin_roles`, `departments`, `admin_access_tokens`, `admin_careers_sessions`, `admin_careers_login_attempts`, `admin_password_resets` |
| CRM | `contact_leads`, `quote_requests`, `lead_follow_ups`, `lead_interactions`, `lead_score_history`, `request_assignment_history`, `request_routing_rules` |
| Careers | `careers_jobs`, `career_applications`, `career_application_status_history` |
| Operations | `offices`, `services`, `admin_notifications`, `admin_settings`, `activity_logs` |
| Public | `website_enquiries`, `newsletter_subscribers`, `tracking_searches` |
| Monitoring | `website_error_logs` |

The repository schema exports 26 tables. Local stores mirror subsets and are enabled by environment flags rather than represented by database collections.

## Entity relationships

```mermaid
erDiagram
  admin_roles ||--o{ users : admin_role_key
  departments ||--o{ users : department_id
  offices ||--o{ users : office_id
  departments ||--o{ contact_leads : department_id
  offices ||--o{ contact_leads : assigned_office_id
  users ||--o{ contact_leads : assigned_user_id
  departments ||--o{ quote_requests : department_id
  offices ||--o{ quote_requests : assigned_office_id
  users ||--o{ quote_requests : assigned_user_id
  careers_jobs ||--o{ career_applications : job_id
  departments ||--o{ career_applications : department_id
  offices ||--o{ career_applications : assigned_office_id
  users ||--o{ career_applications : assigned_user_id
  career_applications ||--o{ career_application_status_history : application_id
  users ||--o{ admin_notifications : user_id
  users ||--o{ admin_careers_sessions : user_id
  users ||--o{ admin_access_tokens : user_id
  users ||--o{ activity_logs : user_id
  users ||--o{ lead_follow_ups : assigned_user_id
  departments ||--o{ request_routing_rules : department_id
  offices ||--o{ request_routing_rules : office_id
  users ||--o{ request_routing_rules : designated_user_id

  users {
    uuid id PK
    text name
    text email UK
    text password_hash
    enum role
    text status
    text admin_role_key FK
    boolean is_super_admin
  }
  contact_leads {
    serial id PK
    text name
    text email
    text phone
    text crm_status
    integer lead_score
    uuid assigned_user_id FK
  }
  quote_requests {
    serial id PK
    text customer_name
    text reference_number UK
    uuid idempotency_key UK
    uuid assigned_user_id FK
  }
  careers_jobs {
    uuid id PK
    text title
    boolean published
    boolean filled
  }
  career_applications {
    uuid id PK
    uuid job_id FK
    bytea resume_data
    text status
    text reference_number UK
  }
```

## Important constraints and indexes

- Unique lower-case department names.
- Unique employee IDs and email addresses.
- Partial unique index ensures at most one database row where `is_super_admin = true`.
- Unique quote reference/idempotency and career application reference/idempotency values.
- Indexed CRM status, score, creation date, assigned user, and career status.
- Routing tables constrain request type, assignment mode, and strategy values.
- Cascades exist for careers sessions/tokens and application history; some user references use `set null`.
- Public business entities use serial IDs while admin/HR entities use UUID IDs.

## Design observations

Confirmed observations:

- Lead history tables use polymorphic `lead_type` + text `lead_id`, rather than foreign keys to lead tables.
- Career application resume bytes are stored in PostgreSQL `bytea`, avoiding object-storage configuration but increasing database/storage costs.
- The schema mixes normalized foreign keys with `department` text on users.
- Local JSON stores duplicate or approximate database structures and can diverge from schema behavior.
