# 06 - API Documentation

All implemented routes are beneath `/api`. Source route aggregators are [routes/index.ts](../../apps/api/src/routes/index.ts:1), [routes/admin.ts](../../apps/api/src/routes/admin.ts:351), [routes/careers.ts](../../apps/api/src/routes/careers.ts:273), [routes/submissions.ts](../../apps/api/src/routes/submissions.ts:311), and [routes/website.ts](../../apps/api/src/routes/website.ts:1).

## Health and website

| Method | Route | Auth | Purpose |
|---|---|---|---|
| GET | `/api/health`, `/api/healthz` | Public | Service health |
| GET | `/api/db-health` | Public | Database connectivity |
| GET | `/api/maintenance-status` | Public | Current maintenance state |
| GET | `/api/website/seo?page=...` | Public | Public page SEO metadata |
| POST | `/api/telemetry/errors` | Public | Sanitized frontend error telemetry |

## Public submissions

| Method | Route | Auth | Entity |
|---|---|---|---|
| POST | `/api/franchise-applications` | Public | `contact_leads` |
| POST | `/api/quotes` | Public | `quote_requests` |
| POST | `/api/newsletter` | Public | `newsletter_subscribers` |
| POST | `/api/tracking` | Public | `tracking_searches` |
| GET | `/api/offices` | Public | `offices` |

## Public careers

| Method | Route | Auth | Entity |
|---|---|---|---|
| GET | `/api/careers/jobs` | Public | `careers_jobs` |
| POST | `/api/careers/applications` | Public; resume upload | `career_applications` |

## General admin authentication

| Method | Route | Auth | Purpose |
|---|---|---|---|
| POST | `/api/admin/auth/bootstrap` | Bootstrap token | Create initial Super Admin |
| GET | `/api/admin/auth/bootstrap-status` | Public | Setup status |
| POST | `/api/admin/auth/login` | Public | Create admin session |
| POST | `/api/admin/auth/logout` | Session | Revoke session |
| GET | `/api/admin/auth/me` | Session | Current identity |
| PATCH | `/api/admin/auth/profile` | Session | Update profile |
| POST | `/api/admin/auth/password` | Session | Change password |
| POST | `/api/admin/auth/claim-super-admin` | Authenticated user + bootstrap token | Claim Super Admin |

## Super Admin APIs

| Method | Route | Purpose |
|---|---|---|
| GET/POST/PATCH/DELETE | `/api/admin/roles` and `/api/admin/roles/:key` | Custom role management |
| GET/POST/PATCH/DELETE | `/api/admin/departments` and `/api/admin/departments/:id` | Department management |
| GET/PUT | `/api/admin/request-routing` and `/api/admin/request-routing/:type` | Request routing configuration |
| GET/POST/PATCH/DELETE | `/api/admin/users` and `/api/admin/users/:id` | Staff/user administration |
| GET/POST | `/api/admin/password-resets` | Password reset issuance |
| GET/POST/PATCH/DELETE | `/api/admin/access-tokens*` | API bearer-token lifecycle |
| GET/PUT | `/api/admin/system/maintenance` | Maintenance mode |
| GET/PUT | `/api/admin/website/seo` | Public SEO metadata |
| GET | `/api/admin/system/health` | System health |
| GET/POST | `/api/admin/system/errors*` | Error review/resolution |

## CRM and operations

| Method | Route | Required permission |
|---|---|---|
| GET | `/api/admin/dashboard` | `dashboard.view` or Super Admin |
| GET/PATCH | `/api/admin/leads*` | Shipping/franchise/contact and assignment permissions |
| GET/POST/PATCH | `/api/admin/follow-ups*` | `followups.*` |
| GET/PUT | `/api/admin/settings/scoring*` | `lead_scoring.view/manage` |
| GET/POST/PATCH | `/api/admin/offices*` | `offices.*` |
| GET/PATCH/POST | `/api/admin/notifications*` | `notifications.*` |
| GET | `/api/admin/activity` | `audit.view` |
| GET | `/api/admin/assignees` | Authenticated |

## HR careers

| Method | Route | Purpose |
|---|---|---|
| POST | `/api/admin/careers/verify` | Activation/login verification |
| POST | `/api/admin/careers/login` | HR sign-in |
| DELETE | `/api/admin/careers/verify` | Sign out |
| GET | `/api/admin/careers/profile` | HR identity |
| GET | `/api/admin/careers/dashboard` | HR statistics |
| GET/POST/PATCH/DELETE | `/api/admin/careers/jobs*` | Vacancy lifecycle |
| GET/PATCH | `/api/admin/careers/applications*` | Application lifecycle |
| GET | `/api/admin/careers/applications/:id/resume` | Protected resume download |
| GET | `/api/admin/careers/applications/:id/history` | Status history |

## Frontend mapping

| Frontend module | API endpoints | Database |
|---|---|---|
| Public quote page | `POST /api/quotes` | `quote_requests`, routing/history |
| Franchise page | `POST /api/franchise-applications` | `contact_leads` |
| Tracking page | `POST /api/tracking` | `tracking_searches` |
| Careers page | `GET /api/careers/jobs`, `POST /api/careers/applications` | careers tables |
| Contact page | `GET /api/offices` | `offices` |
| Admin portal | `/api/admin/*` | Identity, CRM, careers, website, operations |
| HR portal | `/api/admin/careers/*`, `/api/admin/notifications*` | Careers, identity, notifications |

## Contract limitation

The current [OpenAPI file](../../packages/api-spec/openapi.yaml) documents only a health response and is not a complete API contract for the implemented routes. Zod route schemas and source route handlers are the authoritative implemented contract.
