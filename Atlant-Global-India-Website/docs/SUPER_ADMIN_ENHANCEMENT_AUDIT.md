# Super Admin Enhancement: Existing-System Audit

**Audit date:** 2026-12-01  
**Scope:** Local source, schema, migrations, frontend, and deployment configuration. No application, database, or production configuration was changed during this audit.

## Access and verification

- GitHub MCP repository search was available and returned no matching public repository for `AGI-WEB Atlant Global India`.
- No PostgreSQL/database MCP tool was available in tool discovery. The live database, current production records, migration state, and production service status could not be inspected.
- The local workspace was available at `E:\Atlant-Global-India-Website\Atlant-Global-India-Website`. The pasted project directory name does not match this local workspace path.
- `.env` files and secret values were not read or disclosed.

## Existing architecture

- pnpm monorepo with a React, TypeScript, Vite website using Wouter; an Express 5 API; and PostgreSQL through Drizzle ORM.
- Database schema is defined in `packages/database/src/schema/index.ts`; additive SQL migrations are in `packages/database/migrations`.
- Render configuration builds the website and API as a Node service and uses environment-provided database and admin secrets. No GitHub Actions workflow was present in the inspected workspace.
- The database package exposes `push`, `push-force`, and `migrate` scripts. The Render build/start commands do not run migrations automatically; migration execution and production results were not verified.
- The API supports a local JSON admin-store mode when `ADMIN_STORAGE=local` or `CAREERS_STORAGE=local`; Render does not enable that mode in its checked-in configuration.

## Existing functionality that can be reused

- Separate `/user`, `/super-admin`, and HR careers routes with branded sign-in and responsive admin layouts; legacy `/admin` redirects to `/user`.
- Super Admin-only backend authorization for user, role, department, request-routing, maintenance, SEO, error-log, and system-health operations.
- Custom roles and backend permission middleware; role permissions are stored in `admin_roles`.
- User creation, editing, role/status changes, department and office assignment, duplicate checks, and safeguards around the Super Admin and last active administrator.
- Department CRUD and request routing by department/office, with assignment history.
- Lead, follow-up, careers, office-directory, reports, activity, and notification workflows.
- Existing system health reports API uptime/response time, PostgreSQL connectivity, maintenance state, and recorded website errors. It explicitly reports backup and external monitoring as not configured.
- Shared brand tokens, DM Sans typography, crimson/light-neutral palette, responsive admin styles, and consistent page/interactions animations across Super Admin, admin/staff, and HR workspaces, with reduced-motion handling.

## Important constraints and gaps

### Identity, users, and departments

- User creation currently requires a password; there is no general administrator invitation table or email-delivery workflow. HR account activation is a separate existing flow and should not be mistaken for general invitations.
- User data supports employee ID, department, office, designation, and mobile, but not joining date, reporting manager, or profile-photo references. Departments have no head/manager assignment fields.
- The schema has a unique index limiting `is_super_admin = true` to one account. Existing server checks protect that account and the last active administrator; expanding the Super Admin model would require an explicit compatibility decision and migration.

### Security and audit

- Passwords use `scrypt`; the admin session cookie is `HttpOnly`, `SameSite=Strict`, `Secure` in production, and signed with an eight-hour expiry.
- General admin sessions are signed/stateless. A session-version change can invalidate a user's sessions together, but there is no inventory for listing or revoking a single admin session. Persisted session records exist for the separate careers portal.
- Rate limiting in Express is held in an in-process map, so it is not shared between multiple API instances. The careers login has separate persistent lockout records; no equivalent persistent failed-login history was found for general admin sign-in.
- `activity_logs` provides a reusable activity history, but the inspected audit helper does not populate IP addresses or before/after values. The activity API is capped at the latest 100 records; a complete immutable security audit centre is not present.
- There are no dedicated IP allow/deny, MFA, individual admin-session management, or emergency-lockdown modules in the inspected routes.

### Operations and integrations

- Backup status is explicitly `not_configured`; no backup provider/schedule or restore workflow was found.
- No general email transport or invitation-delivery configuration was found. Email delivery must remain pending until configured by the project owner.
- No live deployment-history/rollback or integration-credential management API was found. These must not be represented with fabricated records or controls.
- Database administration is limited to application health checks and controlled Drizzle schema tooling; there is no supported safe database-control UI.

## Recommended implementation sequence

1. **Baseline and invariants:** add focused tests around current Super Admin access, user lifecycle, and existing feature behavior; preserve existing identity, login routes, and public-site behavior.
2. **Security data foundation:** design additive migrations for auditable security events and persistent session management; define retention, actor attribution, revocation semantics, and migration rollback before introducing UI.
3. **Account lifecycle and access boundaries:** extend department/user metadata only where supported, keep backend authorization authoritative, and implement general invitations only after an approved email transport is configured.
4. **Master dashboard and Security Centre:** show database-backed metrics and actual system status; implement audit/session/login reporting without fake values.
5. **Operational modules:** build backup, integration, and deployment screens only against verified providers or deployment APIs. Until then, show explicit unavailable/configuration-needed states and do not expose destructive controls.
6. **Reports, UI, and regression testing:** enforce permissions and data minimization in exports; follow existing brand/motion/accessibility patterns; test public pages, admin roles, API authorization, responsive behavior, and reduced motion.
7. **Deployment readiness:** run tests/builds and document required environment variables and safe migration order. Do not deploy or operate on production data without explicit authorization and verified access.

## Pending external inputs

- Email: intentionally not configured now; the project owner will configure it later. Invitation delivery remains pending.
- Backups: no provider or storage destination was identified. Backup/restore operations remain unavailable until one is selected and verified.
- Production database and monitoring access: unavailable in this session, so actual production status cannot be certified.

## Audit status

The source-level audit and implementation sequence are complete. No application code, schema, migration, production data, or secret configuration was changed as part of the audit itself. Follow-up implementation and validation are recorded below.

## Initial implementation slice

- The Super Admin System Controls page displays live admin/staff account totals, active/inactive counts, administrator count, department count, and branch count from the existing admin-user, department, and office APIs.
- It reuses the existing API/database health endpoint and shows its backup and external-monitoring statuses alongside the other system-health cards.
- Active sessions, general admin failed logins, and pending approvals display as unavailable because no reliable data source/workflow exists for them yet.
- The Dashboard quick view retains its existing CRM metrics and does not request or display the Super Admin account/system overview.
- Email delivery, backup/restore operations, schema migrations, and production deployment remain unconfigured/unperformed.

Validation of this slice:

- API and website TypeScript checks passed.
- All 8 API tests passed.
- Website production build passed. Vite emitted the existing large-chunk warning (502.67 kB main JS chunk).
- No live database, production records, or production service was available for verification.

## Enquiry Excel reports

- The public site currently submits shipping quote requests, franchise applications, and job applications. The Contact page has no enquiry form or submission endpoint; the `website_enquiries` table is not connected to a current public form, so Contact Us records are not fabricated or included.
- Added a Super Admin-only `GET /api/admin/reports/enquiries.xlsx` endpoint and ExcelJS workbook generation. The Reports page supports selecting one or more real enquiry types, all/daily/weekly/month-to-date/custom date filters, and exact stored-status filters.
- Exports include a summary sheet and a separate sheet for each selected category. Available fields include submission time, current status, contact/form data, assigned staff/department/office, and the latest stored follow-up for quote/franchise records. Job exports include the resume filename but never the stored resume bytes.
- The endpoint reads the existing database or configured local stores, uses UTC for date boundaries and displayed timestamps, and returns an explicit `413` error when the result exceeds 50,000 rows rather than silently truncating it. Empty categories retain a header-only worksheet.
- No migration or public submission workflow was changed. ExcelJS was added as an API dependency.

Validation:

- API TypeScript check and production build passed; all 12 API tests passed, including focused date/status filtering, workbook sheet/content/format, and empty-report tests.
- Website TypeScript check and production build passed. Vite still reports the main-chunk warning (508.60 kB).
- Production database records were unavailable, so filtering and workbook behavior were verified with focused test data rather than live enquiries.
