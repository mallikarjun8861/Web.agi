# 01 - Existing Workflows

## Scope and evidence

The implementation has Express route modules, PostgreSQL/Drizzle persistence, optional JSON stores, Wouter internal pages, role/permission middleware, quote/franchise routing, and a separate careers/HR workflow. The public contact form should not be assumed to be implemented as CRM intake: `websiteEnquiriesTable` is present, but no submission route or tested call to it was found.

## Architecture and entry points

```mermaid
flowchart LR
  Public[Public website] --> Submission["POST /api/quotes\nPOST /api/franchise-applications"]
  Public --> Careers["GET/POST /api/careers"]
  Internal[Admin portal] --> AdminAPI["/api/admin/*"]
  HR[HR portal] --> CareersAPI["/api/admin/careers/*\nor /api/admin/hr/careers/*"]
  AdminAPI --> PG[(PostgreSQL / Drizzle)]
  AdminAPI --> JSON[Optional local JSON store]
  CareersAPI --> PG
  CareersAPI --> JSON
```

Sources:
- `apps/api/src/routes/index.ts`
- `apps/api/src/app.ts`
- `apps/website/src/pages/admin-portal-page.tsx`
- `apps/website/src/pages/careers-admin-page.tsx`
- `packages/database/src/schema/index.ts`

## A. Authentication and account access

**Initiator:** Super Admin or bootstrap administrator.

**Existing implementation:**
- General admin authentication: `/api/admin/auth/login`, session cookie, `/api/admin/auth/me`, profile and password routes.
- Super Admin bootstrap and one-time claiming are implemented.
- Super Admin creates, edits, disables, and deletes internal accounts through `/api/admin/users`.
- Default roles include Super Admin, Administrator, HR Manager, HR Executive, Employee, and Sales Manager.
- Permissions are role-based, with custom permission arrays supported.
- Employees are restricted to assigned requests and some assigned reports through `assignedRequestsOnly()`.
- Password reset initiation and access token management are Super Admin operations.
- Careers/HR uses separate verification/login/session logic through `/api/admin/careers/*`.

**Data:** `usersTable`, `adminRolesTable`, `adminAccessTokensTable`, `adminCareersSessionsTable`, `adminPasswordResetsTable`, `activityLogsTable`.

**UI:** Admin portal authentication and account management in `apps/website/src/pages/admin-portal-page.tsx`; separate careers login in `careers-admin-page.tsx`.

## B. Shipping enquiry to request

**Initiator:** Public website visitor.

**Steps:**
1. Submit `POST /api/quotes` with customer, company, shipment, and location fields.
2. Zod validates the request.
3. Lead score is calculated using shipping weights.
4. An idempotency key is used as a unique database key.
5. PostgreSQL assigns a `AGI-QT-YYYY-NNNNN` reference number.
6. Request-routing logic assigns department, office, and optional employee.
7. Assignment, score history, notification, and activity records are inserted in the same transaction.
8. Internal CRM returns the lead in `/api/admin/leads`.

**Existing status lifecycle:** `New`, `Contacted`, `Follow-up Required`, `Quotation in Progress`, `Quotation Sent`, `Negotiation`, `Converted`, `Lost`.

**Entities:** `quoteRequestsTable`, `leadScoreHistoryTable`, `requestAssignmentHistoryTable`, `adminNotificationsTable`, `activityLogsTable`.

**Main route:** `apps/api/src/routes/submissions.ts`; routing in `apps/api/src/lib/request-routing.ts`.

## C. Franchise application to lead

**Initiator:** Public website visitor.

**Steps:**
1. Submit `POST /api/franchise-applications`.
2. Zod validates applicant, postal, experience, GST, timeline, location, and message fields.
3. Franchise lead scoring is calculated.
4. Routing assigns department, office, and optional employee.
5. Assignment, score history, notification, and activity records are persisted.
6. The lead is visible in `/api/admin/leads?type=franchise`.

**Existing status lifecycle:** `New`, `Under Review`, `Contacted`, `Follow-up Required`, `Site Assessment`, `Approved`, `Rejected`, `On Hold`.

**Entities:** `contactLeadsTable`, `leadScoreHistoryTable`, `requestAssignmentHistoryTable`, `adminNotificationsTable`, `activityLogsTable`.

## D. Lead assignment and reassignment

**Initiator:** Super Admin configures routing; an incoming submission triggers assignment.

**Existing routing rules by request type:**
- `quote`
- `franchise`
- `job_application`

**Supported modes:** `manual`, `automatic`.

**Supported strategies:** `round_robin`, `least_workload`, `designated_employee`.

**Automatic least-workload implementation counts open quote, franchise, and career records assigned to each eligible employee.**

**Manual reassignment:** `/api/admin/leads/:type/:id` accepts assignment fields when the actor has the relevant `*.assign` permission. `requestAssignmentHistoryTable` records reassignment.

**Protections:** Eligible users must be active staff in the configured department. Employee updates cannot assign another employee.

**Data:** `requestRoutingRulesTable`, `requestAssignmentHistoryTable`, `usersTable`, `departmentsTable`, `officesTable`.

## E. Lead updates, notes, and follow-ups

**Initiator:** Admin/Sales Manager or assigned Employee.

- Leads can be filtered and paginated in `GET /api/admin/leads`.
- Status, assignee, department, office, last-contact date, and estimated value can be updated through `PATCH /api/admin/leads/:type/:id`.
- Internal notes use `POST /api/admin/leads/:type/:id/notes`.
- Score overrides use `POST /api/admin/leads/:type/:id/score-override`.
- History combines interactions, score history, and assignment history.
- Follow-ups are created and completed through `/api/admin/follow-ups*`.
- Employees can only edit progress/status and last-contact fields for their assigned leads.

**Entities:** `leadInteractionsTable`, `leadScoreHistoryTable`, `leadFollowUpsTable`, `requestAssignmentHistoryTable`.

## F. HR and recruitment

**Initiator:** HR user creates/publishes jobs; public visitor applies.

**Application lifecycle:** `new`, `reviewing`, `shortlisted`, `rejected`, `hired`.

**Job management:** Create, edit, publish, fill/delete jobs.

**Application flow:**
1. Visitor submits a resume and candidate details to `POST /api/careers/applications`.
2. Resume extension/signature and 5 MB limit are checked.
3. Idempotency key prevents duplicate application submission.
4. The active job is validated.
5. Routing assigns department, office, and employee.
6. Application, status history, assignment, and notification records are created transactionally.
7. HR reviews and changes status.
8. Assignment and status history remain available.
9. Resume download is protected by Careers or general-admin session checks and application permissions.

**Entities:** `careersJobsTable`, `careerApplicationsTable`, `careerApplicationStatusHistoryTable`, `requestAssignmentHistoryTable`, `adminCareersSessionsTable`.

## G. Roles, departments, offices, and configuration

- Super Admin manages custom roles and permissions.
- Super Admin manages departments and request-routing rules.
- Authorized Admin/HR roles manage offices.
- Office public visibility and static import are implemented.
- Super Admin manages maintenance and website SEO metadata.
- The public website reads managed offices from `/api/offices`, with static JSON fallback.

**Entities:** `adminRolesTable`, `departmentsTable`, `officesTable`, `requestRoutingRulesTable`, `adminSettingsTable`, `websiteErrorLogsTable`.

## H. Dashboards, notifications, activity, and reports

- `/api/admin/dashboard` is role-aware and uses assigned-only data for Employee accounts.
- `/api/admin/notifications` provides notifications and read state.
- `/api/admin/activity` provides activity history with permission `audit.view`.
- `/api/admin/follow-ups` lists pending/completed/overdue follow-ups.
- Leads are exportable from the Admin portal by paging through `/api/admin/leads`.
- The portal contains a reports view, but the implementation should be validated against the KPI data returned and not assumed to be a separate reporting engine.

**Entities:** `adminNotificationsTable`, `activityLogsTable`, `leadFollowUpsTable`, lead and careers tables.

## I. Other public submissions

- Newsletter: `/api/newsletter`, unique email in `newsletterSubscribersTable`.
- Tracking: `/api/tracking`, stores searches and a caller-supplied/default status.
- No courier provider integration was found. Tracking is not genuine live tracking.

## Existing workflow diagram

```mermaid
sequenceDiagram
  participant Public as Public Visitor
  participant API as Express API
  participant Route as Routing Service
  participant DB as PostgreSQL
  participant Admin as Internal Admin

  Public->>API: Submit quote/franchise/application
  API->>API: Validate + score
  API->>DB: Read routing rule
  API->>Route: Select assignee
  Route-->>API: Department/office/user
  API->>DB: Insert request + history + notification
  API-->>Public: Reference or success
  Admin->>API: View/filter/update/follow-up
  API->>DB: Update + audit/history
```
