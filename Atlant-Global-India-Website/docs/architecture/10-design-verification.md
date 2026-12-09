# 10 - Proposed Design Verification Report

**Verification date:** 2026-11-30

**Source status:** Verified against the repository source. A standalone proposed architecture document was not found in the workspace or attachment list. Accordingly, this report compares the explicit proposed items in the verification request and the repository's combined architecture document with the actual implementation.

## A. Executive Summary

ATLANT GLOBAL INDIA is a pnpm monorepo containing a React 19/Vite 7 public website and private portals, an Express 5 API, and PostgreSQL persistence through Drizzle ORM. The production API is also the static-file host for the built React application.

Confirmed implementation areas include public marketing and submission pages, quote and franchise lead capture, careers jobs and resume applications, CRM-style lead management, HR account activation and careers sessions, office management, role/permission data, maintenance, SEO settings, notifications, audit/error logs, and deployment through Render or GitHub Pages.

Confirmed roles are Super Admin, Administrator, Sales Manager, HR Manager, HR Executive, Employee, and custom permission roles. There is no implemented `sub_admin` role or separate Sub-Admin hierarchy. There is also no customer account portal or customer login. The public visitor and customer role in the database enum do not create an existing self-service user interface.

Important limitations:

- The proposed React/Express/PostgreSQL/Drizzle architecture is confirmed.
- Modular monolith is a reasonable target description, but the current implementation is only partially modular.
- Super Admin MFA and recovery codes are not implemented.
- Unified Admin/HR authentication is not implemented; there are separate session mechanisms.
- Department data exists, but assigned-user restrictions need route-by-route review.
- The OpenAPI package is incomplete.
- No automated test/spec files were found.
- A tracking-provider integration is not found.

## B. Existing System Inventory

### Technology

| Area | Verified implementation |
|---|---|
| Frontend | React 19.1, Vite 7.3, TypeScript, Wouter |
| UI | Tailwind 4, Radix-oriented components, Lucide, React Icons, Recharts |
| API | Node.js 22, Express 5.2, Zod |
| Database | PostgreSQL, Drizzle ORM, `pg` |
| Passwords | Node `scrypt` |
| Sessions | HMAC-signed, HttpOnly, SameSite cookies |
| API credentials | SHA-256-hashed bearer-token records |
| Logging | Pino and Pino HTTP |
| Deployment | Render web service and GitHub Pages static workflow |

### Existing Wouter routes

Source: [App.tsx](../../apps/website/src/App.tsx:687).

| Route | Page | Source |
|---|---|---|
| `/` | Home | [site-pages.tsx](../../apps/website/src/pages/site-pages.tsx) |
| `/services` | Services | [site-pages.tsx](../../apps/website/src/pages/site-pages.tsx) |
| `/quote` | Quote | [site-pages.tsx](../../apps/website/src/pages/site-pages.tsx) |
| `/tracking` | Tracking | [site-pages.tsx](../../apps/website/src/pages/site-pages.tsx) |
| `/opportunities` | Opportunities | [site-pages.tsx](../../apps/website/src/pages/site-pages.tsx) |
| `/business` | Franchise | [site-pages.tsx](../../apps/website/src/pages/site-pages.tsx) |
| `/about` | About | [site-pages.tsx](../../apps/website/src/pages/site-pages.tsx) |
| `/resources` | Resources/FAQs | [site-pages.tsx](../../apps/website/src/pages/site-pages.tsx) |
| `/careers` | Public careers | [careers-page.tsx](../../apps/website/src/pages/careers-page.tsx) |
| `/login` | User-type selection for existing login routes | [user-type-selection-page.tsx](../../apps/website/src/pages/user-type-selection-page.tsx) |
| `/super-admin/login` | Super Admin sign-in | [super-admin-login-page.tsx](../../apps/website/src/pages/super-admin-login-page.tsx) |
| `/super-admin` | Super Admin dashboard | [admin-portal-page.tsx](../../apps/website/src/pages/admin-portal-page.tsx) |
| `/user` | General admin/CRM portal | [admin-portal-page.tsx](../../apps/website/src/pages/admin-portal-page.tsx) |
| `/admin` | Redirects to `/user` | [App.tsx](../../apps/website/src/App.tsx) |
| `/hr/careers` | HR careers workspace | [careers-admin-page.tsx](../../apps/website/src/pages/careers-admin-page.tsx) |
| `/admin/careers` | HR careers alias | [careers-admin-page.tsx](../../apps/website/src/pages/careers-admin-page.tsx) |
| `/contact` | Contact/branch directory | [site-pages.tsx](../../apps/website/src/pages/site-pages.tsx) |
| `*` | Not found | [not-found.tsx](../../apps/website/src/pages/not-found.tsx) |

Verified route count: 17 named routes plus the catch-all not-found route: 10 public website routes, one user-type selection route, and six existing portal routes or aliases.

### Existing private views

The general portal is state-based within `/user`. Source: [admin-portal-page.tsx](../../apps/website/src/pages/admin-portal-page.tsx:232).

- Dashboard
- My Requests
- All Leads
- Follow-ups
- Careers
- Branch Directory
- Reports
- Activity
- Notifications
- Departments
- Request Routing
- Admin Users and Permissions
- Roles and Permissions
- Profile
- Password
- Access Tokens
- System Controls
- SEO Management

The HR workspace uses `/hr/careers` or `/admin/careers` and state-based views:

- Dashboard
- Applications/leads
- Job openings
- Notifications
- Profile

### Existing database tables

The schema exports 26 PostgreSQL tables:

1. `departments`
2. `admin_roles`
3. `users`
4. `contact_leads`
5. `quote_requests`
6. `website_enquiries`
7. `services`
8. `newsletter_subscribers`
9. `tracking_searches`
10. `activity_logs`
11. `website_error_logs`
12. `lead_follow_ups`
13. `lead_interactions`
14. `lead_score_history`
15. `offices`
16. `request_routing_rules`
17. `admin_notifications`
18. `admin_settings`
19. `admin_access_tokens`
20. `admin_careers_sessions`
21. `admin_careers_login_attempts`
22. `admin_password_resets`
23. `careers_jobs`
24. `career_applications`
25. `request_assignment_history`
26. `career_application_status_history`

Source: [packages/database/src/schema/index.ts](../../packages/database/src/schema/index.ts:28).

### Existing API route count

Route registrations found in source:

- 2 health route registrations in one array route
- 62 general-admin registrations
- 15 careers/HR registrations
- 4 public submission registrations
- 4 public website/system registrations

This is 86 `router.get/post/put/patch/delete` registrations or route arrays, counting array-form health as one route registration. The implemented paths should be treated as source truth rather than the current OpenAPI document.

## C. Verification Matrix

| Feature or Statement | Proposed Design | Actual Implementation | Status | Source File and Line | Findings |
|---|---|---|---|---|---|
| React/TypeScript frontend | React SPA | React 19.1, TypeScript, Vite | CONFIRMED | [apps/website/package.json](../../apps/website/package.json:1) | Actual implementation matches the proposed stack |
| Express backend | Express API | Express 5.2 route modules | CONFIRMED | [apps/api/package.json](../../apps/api/package.json:1) | API is bundled and statically hosts the website |
| PostgreSQL/Drizzle | PostgreSQL | Drizzle with `pg`; PostgreSQL only when configured | CONFIRMED | [packages/database/src/index.ts](../../packages/database/src/index.ts:1) | Local JSON stores exist as development fallback |
| Modular monolith | Recommended architecture | Mostly monolithic route/page modules plus shared libraries | PARTIALLY IMPLEMENTED | [routes/admin.ts](../../apps/api/src/routes/admin.ts:351), [admin-portal-page.tsx](../../apps/website/src/pages/admin-portal-page.tsx:232) | The modular monolith is a suitable target, not the current implementation |
| Public website routes | Existing/public routes | 10 public routes, no public customer account routes | CONFIRMED/PARTIAL | [App.tsx](../../apps/website/src/App.tsx:690) | `/opportunities` is an additional public route |
| Super Admin role | `is_super_admin` wildcard role | One partial unique Super Admin; wildcard permissions | CONFIRMED | [schema/index.ts](../../packages/database/src/schema/index.ts:50), [005_admin_rbac.sql](../../packages/database/migrations/005_admin_rbac.sql:1) | System role cannot be deleted, but Super Admin protection is password/secret based, not MFA |
| Admin role | Administrator | Administrator role with granular permissions | CONFIRMED | [admin-rbac.ts](../../apps/api/src/lib/admin-rbac.ts:24) | Legacy `admin` maps to Administrator |
| Sub-Admin role | Sub-Admin hierarchy | No Sub-Admin role, enum, or route | WRONG | [admin-rbac.ts](../../apps/api/src/lib/admin-rbac.ts:1) | Custom permissions and Employee role provide reduced access |
| User/customer role | Customer portal | `customer` enum exists; no customer login/page found | NOT FOUND | [schema/index.ts](../../packages/database/src/schema/index.ts:20) | Customer role is only a schema enum |
| HR roles | HR management roles | HR Manager and HR Executive exist | CONFIRMED | [admin-rbac.ts](../../apps/api/src/lib/admin-rbac.ts:53) | They use separate careers authentication |
| Department management | Department-aware access | Departments and department links exist | CONFIRMED | [013_departments_and_request_routing.sql](../../packages/database/migrations/013_departments_and_request_routing.sql:1) | Department restrictions vary by route and are not universal |
| Assigned-user restrictions | Restrict views by assignee | CRM and general HR have assigned-only handling; dedicated careers routes require broad `applications.view` | PARTIALLY IMPLEMENTED | [admin.ts](../../apps/api/src/routes/admin.ts:1501), [admin.ts](../../apps/api/src/routes/admin.ts:2148), [careers.ts](../../apps/api/src/routes/careers.ts:820) | Separate API surfaces have different permission contracts; verify intended access, but no assigned-only data leak was confirmed |
| Granular permissions | Granular permission matrix | Permission arrays and route guards exist | CONFIRMED | [admin-rbac.ts](../../apps/api/src/lib/admin-rbac.ts:1), [admin-auth.ts](../../apps/api/src/lib/admin-auth.ts:1043) | Matrix is not complete for every custom route; one careers route gap is confirmed |
| Admin sessions | Server-side sessions | Eight-hour signed cookie plus database-backed identity/session version | CONFIRMED | [admin-auth.ts](../../apps/api/src/lib/admin-auth.ts:984) | Session records are represented by session versions and tokens, not a general session table |
| HR sessions | Unified or separate sessions | Separate persisted careers sessions | CONFIRMED as separate | [admin-auth.ts](../../apps/api/src/lib/admin-auth.ts), [careers.ts](../../apps/api/src/routes/careers.ts:273) | Proposed unification is not implemented |
| MFA for Super Admin | TOTP or comparable MFA | No MFA fields, routes, or verification flow | NOT FOUND | [admin-auth.ts](../../apps/api/src/lib/admin-auth.ts:1) | Do not claim Super Admin MFA |
| Recovery codes | Super Admin recovery codes | No recovery-code storage or routes | NOT FOUND | [schema/index.ts](../../packages/database/src/schema/index.ts:324) | Proposed database and recovery flow is absent |
| Password reset | Super Admin reset | Implemented Super Admin reset with reason, session invalidation, and forced change | CONFIRMED | [admin.ts](../../apps/api/src/routes/admin.ts:466), [006_admin_security_controls.sql](../../packages/database/migrations/006_admin_security_controls.sql:1) | Reset does not email a password; operations depend on secure manual transfer |
| HR activation | Activation code | Implemented | CONFIRMED | [careers.ts](../../apps/api/src/routes/careers.ts:273), [012_careers_account_activation.sql](../../packages/database/migrations/012_careers_account_activation.sql:1) | Activation is a single code plus credentials |
| Website content management | CMS for public content | Limited SEO and maintenance settings; no general CMS | PARTIALLY IMPLEMENTED | [admin.ts](../../apps/api/src/routes/admin.ts:1091), [admin.ts](../../apps/api/src/routes/admin.ts:1126) | Static React content remains in source/data files |
| File uploads | Resume upload | 5 MB, extension/signature, PostgreSQL `bytea` or local base64 storage | CONFIRMED/PARTIAL | [careers.ts](../../apps/api/src/routes/careers.ts:504) | Signature checks are not malware scanning |
| Shipment tracking | Live tracking API | Audit-only tracking status, no provider integration | WRONG/PARTIAL | [submissions.ts](../../apps/api/src/routes/submissions.ts:493) | UI does not resolve a live tracking record |
| API documentation | Complete OpenAPI | OpenAPI package is not a complete implementation contract | WRONG/PARTIAL | [packages/api-spec/openapi.yaml](../../packages/api-spec/openapi.yaml) | Zod route schemas are the implemented contract |
| Automated tests | Automated tests | No test/spec files found | NOT FOUND | Workspace-wide test search | CI currently lacks verified test coverage |
| Backups | Automated backup process | Deployment control UI reports backups as not configured | PARTIALLY IMPLEMENTED | [admin.ts](../../apps/api/src/routes/admin.ts:1153) | SQL dump procedure exists only in setup documentation |
| External uptime monitoring | Uptime monitor integration | Reported as not configured; no provider adapter | NOT FOUND | [admin.ts](../../apps/api/src/routes/admin.ts:1153) | Health endpoints exist but no external alerting is verified |

## D. Architecture Conflicts

1. **Proposed Sub-Admin tier is absent.** The actual model uses Employee and custom permissions instead.
2. **Proposed unified authentication is absent.** Admin and HR have different cookies and middleware.
3. **Proposed general content management is absent.** Only SEO and maintenance settings are implemented.
4. **Proposed customer portal is absent.** A customer enum is not an authenticated portal.
5. **Proposed modular file structure is only partly implemented.** `admin.ts` and the portal page remain oversized, and business logic is still route-coupled.
6. **Proposed server-side general sessions conflict with the actual cookie model.** The general admin session is signed and resolves a user/session version; it is not backed by a normal `admin_sessions` table.
7. **Proposed API contract is ahead of implementation.** OpenAPI is incomplete compared with implemented routes.
8. **Proposed live tracking conflicts with actual behavior.** Tracking only stores a submitted tracking number/search and status.
9. **Proposed MFA/recovery are absent and require database/UI/API additions.**
10. **Proposed test suite is absent.**

## E. Security Findings

### Confirmed issues

| Priority | Finding | Evidence | Impact | Recommendation |
|---|---|---|---|---|
| High | In-process rate limiting/lockout state is instance-local | [app.ts](../../apps/api/src/app.ts:10), careers login state | Distributed instances do not share limits and memory data resets on restart | Use Redis or a managed shared store |
| High | Local JSON storage holds PII and resume data | [admin-store.ts](../../apps/api/src/lib/admin-store.ts:1), [careers.ts](../../apps/api/src/routes/careers.ts:504) | Plain runtime files are not a production database/security boundary | Restrict local mode to development and document PostgreSQL-only production |
| Medium | CORS may reflect untrusted origins if configured to an empty allowlist | [app.ts](../../apps/api/src/app.ts:93) | Credentialed cross-origin access risk | Reject missing/empty production CORS configuration; require explicit origins |
| Medium | Resume validation is content/signature validation, not malware scanning | [careers.ts](../../apps/api/src/routes/careers.ts:260) | Malicious files could pass format checks | Add scanned object storage or isolated malware scanning |
| Medium | No MFA or recovery codes | No implementation source found | Bootstrap/password compromise has no second factor | Add MFA/recovery only after threat-model and approval |
| Medium | No automated CSRF token | [app.ts](../../apps/api/src/app.ts:93), cookie settings | SameSite and CORS help but do not prove CSRF coverage | Conduct CSRF review and add explicit token protection for state-changing cookie-auth requests if required |
| Medium | No verified automated tests | Workspace source search | Permission and revocation regressions may ship unnoticed | Add route, auth, session, and data-isolation tests |

### Potential risks

- Admin bootstrap is a high-value setup path protected by a shared bootstrap token; its operational rotation and claim lifecycle should be tested.
- API bearer tokens can use HR/career permissions but super-admin bearer authentication is explicitly denied.
- Session cookies use `Secure` only in production and `SameSite=Strict`; this is a positive control but no general session table exists.
- The general sign-in route has no account-specific lockout implementation; it relies on the global route limiter.
- `X-XSS-Protection: 0` is explicitly set, relying on modern browser/content controls rather than legacy header behavior.
- Public submission endpoints do not require authentication and are exposed to bot abuse; global and route-specific limits exist only in process memory.
- Linked lead history uses polymorphic IDs and is not database-enforced as a foreign key.
- The dedicated `/api/admin/careers/*` application routes require broad `applications.view`; they do not grant access based on `applications.assigned.view` alone. Assigned-only list/history/resume behavior is provided by the separate `/api/admin/hr/careers/*` routes in `admin.ts`. Keep the two permission contracts explicit and test their intended split.

### Audit coverage

Confirmed:

- `activity_logs` stores administrative actions.
- Password resets and assignment/history tables exist.
- Career application status history exists.
- Website error logs and resolution records exist.

Potential gap:

- Status-history inserts may not consistently store a changed-by user ID for careers routes.
- No central immutable audit export or retention control was found.

## F. Database and API Findings

### Database findings

1. **26 tables confirmed.**
2. The schema has 26 exports in [schema/index.ts](../../packages/database/src/schema/index.ts:28).
3. Migration files run through 013 with no migration 010; the numbering gap should be confirmed as intentional by migration history.
4. The migration order is 001-009, 011-013.
5. `users.department` and `users.departmentId` are duplicated models.
6. Lead history tables use `(lead_type, lead_id)` without typed foreign keys.
7. `career_applications.resume_data` stores resume bytes in PostgreSQL.
8. `adminRoles.permissions` and `users.adminRoleKey` provide custom role storage.
9. One partial unique index is intended to enforce a single Super Admin.
10. Assigned data has department, office, and user foreign-key fields in CRM and careers records.
11. Local JSON data is not relational and can diverge from migrations/schema.

### API findings

| Area | Confirmed behavior |
|---|---|
| Health | `GET /api/health`, `GET /api/healthz`, `GET /api/db-health` |
| Public website | SEO, maintenance, telemetry |
| Public submissions | Franchise, quotes, newsletter, tracking |
| Careers | Public job/application and protected job/application APIs |
| General admin | Bootstrap, login, profile, password, user, role, department, routing, CRM, offices, notifications, activity |
| HR | Activation, careers login/logout, profile, dashboard, jobs, applications, resume |
| Super Admin | Maintenance, SEO, health, error review, password reset, tokens |

No `POST /api/contact` route exists. The contact page uses office data and direct phone/email/maps links.

No public live shipment-tracking endpoint or provider integration exists.

The dedicated careers application list is permission-gated by `applications.view`; the general HR application list supports assigned-only filtering. This is separate API behavior, not evidence that an assigned-only identity can access the broad careers list.

No MFA/recovery, general CMS, Sub-Admin, or customer-account API exists.

The current [openapi.yaml](../../packages/api-spec/openapi.yaml) is not an inventory of the implemented API and should not be used as the sole contract until expanded.

## G. Proposed Architecture Assessment

### Implement now after approval

1. Split route and page modules incrementally.
2. Introduce shared typed API/client helpers.
3. Add granular route tests and backend permission assertions.
4. Complete OpenAPI and regenerate typed clients.
5. Enforce department/assignee isolation centrally.
6. Replace in-process limits with shared infrastructure.
7. Move resume storage to scanned object storage if volume/security requires.
8. Add immutable audit/retention procedures.

### Implement with revision

1. **Modular monolith.** Keep pnpm boundaries and monolithic deployment, but extract domain services gradually.
2. **Server-side sessions.** A general session table may be useful, but compatibility with signed cookies and session-version invalidation must be preserved.
3. **Department management.** Keep department entities, but add explicit row-level authorization on every CRM/careers query.
4. **Website CMS.** Add CMS only for content that needs frequent controlled editing; preserve static public rendering and SEO.

### Do not implement without new approval

1. **Sub-Admin role.** The current custom roles and Employee role may satisfy this need.
2. **Unified HR/Admin authentication.** It is implemented as intentional separation and may have workflow benefits.
3. **Super Admin MFA.** Necessary but requires product/security approval for enrollment, recovery, and account recovery.
4. **Public customer portal.** It is outside the currently verified public application scope.
5. **Tracking provider integration.** It requires a provider, credentials, and API contract.

## H. Migration and Implementation Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Permission migration changes route behavior | Existing accounts may lose or gain access | Export current role mappings, add tests, stage permission review |
| Adding assigned-only filters | Existing broad CRM/HR users may see fewer records | Identify intended roles and query behavior per route before implementation |
| Adding a session table | Cookie/session invalidation behavior could break | Preserve session version and token invalidation semantics |
| MFA rollout | Super Admin can become locked out | Add staged enrollment, recovery, secure support reset, and rollback plan |
| Resume object-storage migration | URLs and downloads may break | Keep existing endpoints during dual-read migration |
| CMS migration | Public layout/content may change unintentionally | CMS should manage content only, not layout/styles |
| OpenAPI regeneration | Generated clients or imports may change | Add contract tests and regenerate in a separate approval step |
| Database migration 010 gap | Unknown migration history may miss a required change | Verify migration ledger or database against 001-013 before changes |
| Local JSON data | New data isolation cannot be retroactively guaranteed | Treat development store as non-production and export only approved data |
| GitHub Pages and API split | Static deployment appears to offer API-backed pages that it cannot run | Keep API-backed features on the API-hosted deployment |

## I. Recommended Implementation Plan

### Phase 0 - Security baseline

1. Add failing tests for all protected leads, HR applications, resume downloads, and Super Admin routes.
2. Verify broad-view versus assigned-only behavior across both careers API surfaces; retain the route-specific permission contract.
3. Require explicit CORS configuration in production.
4. Record a migration/database baseline and verify migration 010 history.
5. Add shared environment/rate-limit infrastructure.

### Phase 1 - Authorization and sessions

1. Centralize permission and ownership guards.
2. Document the exact role-to-route matrix.
3. Test account disable, password reset, session invalidation, and API token expiration.
4. Assess MFA against operational recovery requirements.

### Phase 2 - API modularity

1. Split route handlers into domain services/repositories.
2. Keep existing URLs during extraction.
3. Expand OpenAPI from verified route handlers.
4. Add typed API client support.

### Phase 3 - Frontend modularity

1. Split oversized portal pages into feature folders.
2. Centralize fetch/auth/error logic.
3. Preserve the existing public UI/UX.
4. Add route and role visibility tests.

### Phase 4 - Operations

1. Add PostgreSQL backup automation and restore drills.
2. Add external uptime/error alerting.
3. Add CI typecheck/build/test steps.
4. Decide whether resumes remain in PostgreSQL or move to scanned object storage.

### Phase 5 - Optional product features

1. Decide whether a Sub-Admin role is needed before implementation.
2. Decide whether Super Admin MFA is in scope.
3. Decide whether a customer portal is in scope.
4. Decide whether website content editing is in scope.
5. Decide whether live shipment tracking is in scope.

## J. Final Verification Summary

### Confirmed

- React/TypeScript/Vite frontend.
- Express/Node API.
- PostgreSQL/Drizzle persistence.
- Super Admin, Administrator, HR, Sales Manager, and Employee roles.
- General admin and separate HR careers authentication.
- 13 named Wouter routes plus catch-all fallback.
- 26 database table exports and migrations 001-013.
- Permission middleware and route-level API guards.
- Department and request-routing structures.
- Optional local JSON development storage.
- Render and GitHub Pages deployment structures.

### Wrong or contradicted

- No Sub-Admin implementation exists.
- No live tracking-provider integration exists.
- No MFA/recovery-code implementation exists.
- No customer portal exists.
- GitHub Pages cannot provide the API-backed application.
- OpenAPI does not document the complete API.

### Missing

- Customer account APIs/pages.
- Sub-Admin role hierarchy.
- Super Admin MFA and recovery codes.
- General website CMS.
- Automated test suite.
- Shared rate-limit/lockout infrastructure.
- Verified external uptime monitoring and backup automation.
- Live tracking integration.

### Partially implemented

- Department/assigned-user restrictions.
- Modular monolith extraction.
- Website content administration.
- File upload security.
- Audit monitoring.
- Deployment and backup controls.

### Requires clarification

1. Is a standalone Sub-Admin role needed or are custom roles sufficient?
2. Should Super Admin MFA be mandatory, and which recovery workflow is approved?
3. Is a public customer account portal in scope?
4. Is a tracking provider selected and is credential access available?
5. Is the CMS intended for all public content or only SEO/maintenance?
6. Is migration 010 intentionally omitted or missing from repository history?
7. Is the GitHub Pages deployment intended only as static marketing output, or should it have an external API origin?
