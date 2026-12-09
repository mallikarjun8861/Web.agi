# 08 - Technical Assessment

## Existing functional modules

- Public pages and route shell
- Quote/franchise/newsletter/tracking submissions
- Published jobs and resume applications
- Admin/HR sign-in and scoped bearer access
- User, role, department, routing, office, and system administration
- CRM leads, assignments, follow-ups, history, and scoring
- HR dashboard, job management, application status, and resume download
- Maintenance, SEO, notifications, activity, and error monitoring

## Partially implemented or incomplete areas

| Area | Status | Evidence/limitation |
|---|---|---|
| Tracking | Partial | The API records searches but has no live shipment-provider integration |
| Contact submission | Partial/unclear | Public contact UI primarily uses office/contact links; no dedicated contact-lead submission route was identified |
| Services | Static/managed ambiguity | Service pages exist; no complete public CRUD service workflow was verified |
| Newsletter | Backend exists | No newsletter send/campaign/provider integration was identified |
| OpenAPI | Incomplete | [openapi.yaml](../../packages/api-spec/openapi.yaml) is not complete |
| Automated tests | Not found | No test/spec files were found during source inspection |
| External email/SMS | Missing | No mail/SMS integration was identified |
| Sub-Admin role | Not implemented | Permission subsets and Employee role provide limited access instead |

## Security findings

| Priority | Affected files | Confirmed issue or risk | Recommendation |
|---|---|---|---|
| Critical | [admin-auth.ts](../../apps/api/src/lib/admin-auth.ts:984) | Bootstrap/session secrets are single security roots | Use a secret manager and enforce strong rotation; never commit real values |
| High | [app.ts](../../apps/api/src/app.ts:1) | In-process rate limiting and lockouts are not distributed | Use Redis or a shared rate-limit store |
| High | [admin-store.ts](../../apps/api/src/lib/admin-store.ts:1) | Local JSON may store personal data/resumes | Prohibit local stores in production or encrypt and securely back them up |
| Medium | [app.ts](../../apps/api/src/app.ts:1) | CORS behavior depends on explicit/trusted configuration | Make an explicit production allowlist mandatory |
| Medium | [careers.ts](../../apps/api/src/routes/careers.ts:504) | Resume validation is not malware scanning | Add object-storage antivirus or asynchronous scanning |
| Medium | [openapi.yaml](../../packages/api-spec/openapi.yaml) | API specification is incomplete | Generate/update a route-complete OpenAPI contract |
| Medium | [schema/index.ts](../../packages/database/src/schema/index.ts:1) | Polymorphic lead/history references lack foreign keys | Prefer typed foreign keys or a normalized activity entity |

## Architectural findings

| Priority | Area | Finding | Recommendation |
|---|---|---|---|
| High | Route files | `admin.ts` combines many domains and persistence operations | Split into domain services/controllers while preserving routes |
| High | Page modules | `admin-portal-page.tsx` is very large and [careers-admin-page.tsx](../../apps/website/src/pages/careers-admin-page.tsx) is substantial | Split navigation, data hooks, and domain panels |
| Medium | API state | No formal repository/service layer was found | Introduce repositories/services for database operations |
| Medium | Client state | Component-local state and direct `fetch` calls are widespread | Centralize typed API clients and shared auth/error handling |
| Medium | Persistence | Local and PostgreSQL branches coexist | Make PostgreSQL mandatory for production and isolate local adapters |
| Medium | Tests | No automated test suite was verified | Add route/auth/RBAC, validation, and workflow tests |

## Database findings

Confirmed issues:

- Mixed serial and UUID primary keys are not inherently wrong but add integration complexity.
- Polymorphic lead IDs are weakly typed and not enforced by foreign keys.
- `career_applications.resume_data` stores potentially large resumes directly in PostgreSQL.
- `users.department` duplicates `departmentId` and can drift.
- Local JSON stores duplicate persistence behavior and cannot provide relational guarantees.

Potential risks:

- Migration numbering jumps (001-009, 011) and 010 may be absent; migration chain completeness should be verified against the target database.
- Production backup, retention, PII deletion, and resume lifecycle policies are unknown.
- Database constraints for many status strings are not centralized enums and are only route/schema checked.

## Performance and scalability

- Express JSON and static SPA processes can scale as a monolith on one or multiple instances.
- In-process rate limiting breaks down across instances.
- Direct database resume reads/writes may enlarge result sets and transaction/storage cost.
- Large lead/history tables need pagination and indexes; some admin endpoints may aggregate broad datasets.
- No CDN, cache, queue, or external object store is confirmed.

## Maintainability

Positive:

- Shared TypeScript monorepo and package boundaries.
- Central route aggregation and database schema.
- Zod validation in API routes.
- Permission names and role definitions are centralized.

Negative:

- Large route/page files.
- Dual local/database persistence branches.
- Incomplete generated API contract.
- Limited verified tests and CI checks.

## Required improvements

1. Complete server-side permission tests for every protected route.
2. Add integration tests for public submissions, careers, admin login, role changes, and assigned data isolation.
3. Generate a complete OpenAPI contract and typed clients.
4. Split route handlers into services/repositories.
5. Move resumes to object storage if production volume increases.
6. Add shared Redis-backed limits and lockout state.
7. Define PII and resume retention/deletion workflows.
8. Separate GitHub Pages static deployment from the API deployment or add a documented static/API split.
9. Add CI typecheck/build/test and migration verification.
