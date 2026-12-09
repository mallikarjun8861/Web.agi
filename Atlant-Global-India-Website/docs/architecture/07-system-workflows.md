# 07 - System Workflows

## Public quote submission

```mermaid
sequenceDiagram
  participant V as Visitor
  participant FE as Website
  participant API as Express
  participant DB as PostgreSQL

  V->>FE: Submit quote form
  FE->>API: POST /api/quotes + optional Idempotency-Key
  API->>API: Zod validate and lead-score
  API->>DB: Insert quote request
  API->>DB: Create routing/notification/history records
  API-->>FE: Reference number or existing result
  FE-->>V: Success or validation/error message
```

Success/failure: validated data creates `quote_requests` and is marked with CRM status/score; invalid requests return 400 and persistence failures return 500.

## Franchise application

Visitor submits the `/business` form. The API validates fields, builds a lead, scores it, and stores it as a `contact_lead` with `serviceInterest = Franchise Application`. The operator later sees it in CRM according to lead permissions.

## Tracking search

Visitor submits `/tracking` and the API validates and inserts a `tracking_searches` audit record. The API returns the submitted/default status; it does not call an external courier-tracking provider.

## Careers application

```mermaid
flowchart LR
  C[Candidate] --> P[/careers]
  P --> J[GET published jobs]
  J --> F[Submit application and resume]
  F --> V[Zod + upload validation]
  V -->|valid| DB[(career app and bytea resume)]
  V -->|invalid| E[400 validation response]
  DB --> H[HR dashboard/application list]
  H --> S[Status/assignment update]
  S --> SH[Status history]
```

The maximum 5 MB resume limit, supported file type, and signature checks are enforced in the careers route.

## General admin sign-in

```mermaid
sequenceDiagram
  participant U as Admin
  participant FE as /admin
  participant API as Express
  participant DB as PostgreSQL

  U->>FE: Enter credentials
  FE->>API: POST /api/admin/auth/login
  API->>DB: Resolve active user and role
  API->>API: Verify scrypt password
  API-->>FE: HttpOnly signed session cookie
  FE->>API: GET /api/admin/auth/me
  API-->>FE: Identity and permissions
```

If bootstrap is required, the UI offers initial setup using the private bootstrap token.

## HR activation and sign-in

The Super Admin creates or resets an HR account and issues an activation code. The HR user enters the code and account details, then signs in via the careers-specific session. Login attempts are limited and persistent lockout state is stored in `admin_careers_login_attempts`.

## Lead assignment workflow

Super Admin or permitted CRM users configure routing rules for quote, franchise, and job-application request types. A new submission is assigned manually or automatically according to department, office, eligible users, strategy, and designated employee. Assignment changes are written to `request_assignment_history`.

## User management workflow

1. Super Admin opens Users and creates or updates an account.
2. API validates role, role key, department, office, employee ID, and status.
3. Super Admin may disable/delete and reset passwords.
4. Password reset increments session version, forces password change, and records a reset audit row.
5. The affected session becomes invalid.

## Role and permission workflow

Super Admin creates or updates custom roles and permission arrays. Users reference the role key. API route guards authorize each operation independently; the UI also hides unauthorized views.
