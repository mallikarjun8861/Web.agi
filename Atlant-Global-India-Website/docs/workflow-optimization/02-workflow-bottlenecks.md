# 02 - Workflow Bottlenecks

## Priority format

- **Impact:** business effect
- **Existing:** what the source does today
- **Bottleneck:** inefficiency or risk
- **Proposed:** optimization
- **Affected:** source, API, UI, or database components

## P0 - Data integrity and authorization

### 1. Unbounded status representations

**Existing:** Shipping/franchise statuses are free text arrays in `admin.ts`; careers statuses are strings validated at route boundaries.

**Bottleneck:** Status transitions are not enforced server-side as a state machine; status strings can diverge in UI/API code.

**Impact:** Invalid transitions, inconsistent reports, difficult automation.

**Proposed:** Approve canonical enums and transition rules, then enforce them in shared Zod/Drizzle logic. Preserve existing values during migration.

**Affected:** `apps/api/src/routes/admin.ts`, `careers.ts`, `packages/database/src/schema/index.ts`.

### 2. Dual storage implementations

**Existing:** PostgreSQL and local JSON paths are both implemented. The public submissions, dashboard, leads, careers, and history code select storage separately.

**Bottleneck:** Two sources of truth, divergent behavior, and extra branch complexity.

**Impact:** Development-only data can differ from production behavior; JSON contains PII/resumes and is not encrypted.

**Proposed:** Keep JSON only as explicitly documented local fallback. Add parity tests and single persistence service boundaries. Do not migrate or delete existing data without approval.

**Affected:** `admin-store.ts`, `submissions.ts`, `admin.ts`, `careers.ts`, artifacts.

### 3. Contact enquiry route appears incomplete

**Existing:** `websiteEnquiriesTable` exists, but no public contact submission route or CRM workflow was found for it.

**Bottleneck:** Contact-form submissions may not become owned, routed, or auditable requests.

**Impact:** Lost enquiries and an inability to report contact volume.

**Proposed:** Confirm the public Contact UI behavior first. If intended, design a single route and CRM mapping before implementation.

**Affected:** `submissions.ts`, `websiteEnquiriesTable`, public contact page implementation.

## P1 - Workflow efficiency

### 4. Repeated lead loading and dashboard fan-out

**Existing:** Dashboard and list pages load lead data from combined PostgreSQL queries or `loadStoredLeads()`. Some dashboard branches use Promise.all, but other UI transitions issue separate calls.

**Bottleneck:** Repeated full lead aggregation and independent list detail calls can increase latency and navigation work.

**Impact:** Slower dashboards, redundant API traffic, and stale cross-view state.

**Proposed:** Add paginated, server-computed summary endpoints or targeted cache keys. Introduce a shared portal data loader only after defining invalidation rules.

**Affected:** `/api/admin/dashboard`, `/api/admin/leads`, `admin-portal-page.tsx`.

### 5. No explicit task acceptance or next-action field

**Existing:** A lead has assignment and status but no formal acceptance, pending-information, due date, or next-action entity separate from follow-ups.

**Bottleneck:** Assigned users cannot distinguish an acknowledged task from an unreviewed one.

**Impact:** Ownership exists, but work priority and next steps are ambiguous.

**Proposed:** Add optional task lifecycle fields such as `acceptedAt`, `nextActionAt`, `nextActionNote`, and `waitingReason`. Require approval before database migration.

**Affected:** `leadFollowUpsTable`, lead rows, `/api/admin/leads/:type/:id`, portal task views.

### 6. Follow-up status is query-derived and not automatically escalated

**Existing:** Follow-ups persist due time and completion time. The API filters overdue in memory or by a supplied status filter.

**Bottleneck:** No explicit overdue notification/escalation process exists. Dashboard handling differs in PostgreSQL and local mode.

**Impact:** Delayed customer follow-ups.

**Proposed:** Add derived overdue queries, a minimal scheduled check, and explicit escalation rules only after business approval. Preserve manual creation.

**Affected:** `leadFollowUpsTable`, `/api/admin/follow-ups`, dashboard endpoint.

### 7. Assignment workload counts application status but not ageing

**Existing:** Least-workload routing counts open lead/application records, but not due dates, high priority, or waiting duration.

**Bottleneck:** A count does not reflect effort or urgent workload.

**Impact:** New work may go to an employee with fewer but significantly older or more complex requests.

**Proposed:** Keep the existing count initially. Add optional scoring only after approved weighting and a validation period.

**Affected:** `apps/api/src/lib/request-routing.ts`.

### 8. Duplicate detection is mostly submission-key or email-specific

**Existing:** Quote uses an idempotency key and unique DB constraint. Career application uses idempotency key. Newsletter has unique email. Franchise records have no unique duplicate key found.

**Bottleneck:** Repeated franchise applications or enquiries can create separate leads.

**Impact:** Duplicate work and inflated reports.

**Proposed:** Define duplicate criteria by business-approved fields (for example exact normalized phone/email plus time window). Display a match for review instead of silently merging.

**Affected:** `contactLeadsTable`, public franchise route, lead UI.

## P1 - Security and operations

### 9. HR and general-admin application paths are inconsistent

**Existing:** Careers can be accessed through `/api/admin/careers/*` with Careers sessions/tokens and `/api/admin/hr/careers/*` with general sessions.

**Bottleneck:** Parallel route surfaces and permission checks increase regression risk.

**Impact:** Authorization differences and duplicate UI calls.

**Proposed:** Document a canonical HR API surface and keep compatibility routes until tests pass. Do not remove existing endpoints.

**Affected:** `careers.ts`, `admin.ts`, `careers-admin-page.tsx`, `admin-portal-page.tsx`.

### 10. Local in-process rate limiting

**Existing:** `app.ts` uses simple in-process rate limiting.

**Bottleneck:** Limits reset per process and do not share state across instances.

**Impact:** Uneven protection in scaled deployments.

**Proposed:** Preserve limits until deployment architecture is known. Do not add Redis or external infrastructure without a demonstrated requirement.

**Affected:** `apps/api/src/app.ts`.

### 11. Resume protection and long-lived personal data

**Existing:** Resume bytes are stored in PostgreSQL `bytea` or local JSON and are permission-protected by routes.

**Bottleneck:** No retention, redaction, deletion, or malware-scan lifecycle was found.

**Impact:** Privacy and storage risk.

**Proposed:** Add policy review, audit exports, and approved retention rules. Preserve existing records.

**Affected:** `careerApplicationsTable`, careers routes, local artifact store.

## P2 - Database and UI

### 12. Missing composite indexes for some filtered views

**Existing:** Lead tables have status, score, and created indexes; follow-ups have due, lead, and assignee indexes; careers have status/job/created indexes.

**Bottleneck:** Assigned-only/filter combinations may use separate indexes or heap scans as data grows.

**Impact:** Slower list and report queries.

**Proposed:** Measure `EXPLAIN` before adding indexes. Candidate composites include assignee/status/created and follow-up assignee/completion/due.

**Affected:** `packages/database/src/schema/index.ts`, migration plan.

### 13. Portal loads can fan out across independent resources

**Existing:** View changes call multiple load functions. The portal also has a pending-request loading mechanism.

**Bottleneck:** Some views retrieve many resources even if not all are initially visible.

**Impact:** Slow first paint and competing in-flight requests.

**Proposed:** One view-one-load contract where practical, then lazy-load secondary panels.

**Affected:** `admin-portal-page.tsx`, `careers-admin-page.tsx`.

### 14. Reports lack a separate audited metric definition

**Existing:** Dashboard counts and portal exports derive live records. Reports have UI sections, but no dedicated report snapshot or metric catalog was found.

**Bottleneck:** Metric definitions can drift between dashboard, exports, and pages.

**Impact:** Misleading or inconsistent operational reports.

**Proposed:** Create a metric catalog and server-side report aggregation first. Do not invent SLA or employee-quality metrics.

**Affected:** `/api/admin/dashboard`, lead export, reports UI.
