# 02 - Page and Route Inventory

Routes are declared in [App.tsx](../../apps/website/src/App.tsx:690). Public and private route behavior is not permission-based at the Wouter level; private pages perform API session checks.

## Public pages

| Route | Source | Purpose | Key actions/APIs | Tables |
|---|---|---|---|---|
| `/` | [site-pages.tsx](../../apps/website/src/pages/site-pages.tsx) | Company overview and marketing | `/api/maintenance-status`, `/api/website/seo` | Maintenance settings/SEO |
| `/services` | [site-pages.tsx](../../apps/website/src/pages/site-pages.tsx) | Service catalogue | Quote navigation | Services may be static/admin data |
| `/quote` | [site-pages.tsx](../../apps/website/src/pages/site-pages.tsx) | Quote request | `POST /api/quotes` | `quote_requests`, routing/assignment history, notifications |
| `/tracking` | [site-pages.tsx](../../apps/website/src/pages/site-pages.tsx) | Tracking lookup UI | `POST /api/tracking`; currently records the search/status, no live provider lookup | `tracking_searches` |
| `/opportunities` | [site-pages.tsx](../../apps/website/src/pages/site-pages.tsx) | Career/franchise opportunity landing | Navigation only | None |
| `/business` | [site-pages.tsx](../../apps/website/src/pages/site-pages.tsx) | Franchise application | `POST /api/franchise-applications` | `contact_leads`, follow-up/history/notification tables |
| `/about` | [site-pages.tsx](../../apps/website/src/pages/site-pages.tsx) | Company, leadership, operations | `/api/maintenance-status`, `/api/website/seo` | Website settings |
| `/resources` | [site-pages.tsx](../../apps/website/src/pages/site-pages.tsx) | FAQs/resources | Navigation/mail links | None |
| `/careers` | [careers-page.tsx](../../apps/website/src/pages/careers-page.tsx) | Published jobs and application form | `GET /api/careers/jobs`, `POST /api/careers/applications` | `careers_jobs`, `career_applications` |
| `/contact` | [site-pages.tsx](../../apps/website/src/pages/site-pages.tsx) | Contact and branch directory | `GET /api/offices` fallback to static directory | `offices` |

## Private portals

| Route | Source | Implemented views | Authentication |
|---|---|---|---|
| `/login` | [user-type-selection-page.tsx](../../apps/website/src/pages/user-type-selection-page.tsx) | Role selection and navigation to existing sign-in pages | No authentication; navigation only |
| `/super-admin/login` | [super-admin-login-page.tsx](../../apps/website/src/pages/super-admin-login-page.tsx) | Super Admin sign-in | Existing CAPTCHA-protected Super Admin authentication |
| `/super-admin` | [admin-portal-page.tsx](../../apps/website/src/pages/admin-portal-page.tsx) | Super Admin dashboard and system controls | Existing Super Admin session check |
| `/user` | [admin-portal-page.tsx](../../apps/website/src/pages/admin-portal-page.tsx) | Dashboard, My Requests, All Leads, Follow-ups, Careers, Branch Directory, Reports, Activity, Notifications, Departments, Routing, Users, Roles, Profile, Password, Tokens, System, SEO | General admin session or Super Admin-scoped API token |
| `/admin` | Redirects to `/user` | Legacy general-admin URL | N/A |
| `/hr/careers` | [careers-admin-page.tsx](../../apps/website/src/pages/careers-admin-page.tsx) | Dashboard, applications/leads, careers/jobs, notifications, profile | Careers activation/login session or scoped bearer token |
| `/admin/careers` | [careers-admin-page.tsx](../../apps/website/src/pages/careers-admin-page.tsx) | Alias of the HR workspace | Same HR authentication |

The not-found fallback is [not-found.tsx](../../apps/website/src/pages/not-found.tsx).

## Admin portal view inventory

The stateful view list is declared at [admin-portal-page.tsx](../../apps/website/src/pages/admin-portal-page.tsx:232).

| View | Permission gate | API group |
|---|---|---|
| Dashboard | `dashboard.view` or Super Admin | `/api/admin/dashboard`, notifications |
| My Requests | `requests.assigned.view` | `/api/admin/leads` |
| All Leads | Shipping/franchise-specific permissions | `/api/admin/leads`, history, notes, scoring |
| Follow-ups | `followups.view/create/edit` | `/api/admin/follow-ups` |
| Careers | `careers.view/applications.*` | `/api/admin/hr/careers`, `/api/admin/careers/summary` |
| Branch Directory | `offices.view/create/edit/delete` | `/api/admin/offices`, `/api/offices` |
| Reports | `reports.view` or `reports.assigned.view` | Dashboard/leads aggregations |
| Activity | `audit.view` | `/api/admin/activity` |
| Notifications | `notifications.view/read` | `/api/admin/notifications` |
| Profile/password | Authenticated session | `/api/admin/auth/me/profile/password` |
| Departments | Super Admin | `/api/admin/departments` |
| Request Routing | Super Admin | `/api/admin/request-routing` |
| Users | Super Admin | `/api/admin/users` |
| Roles | Super Admin | `/api/admin/roles` |
| Password reset administration | Super Admin | `/api/admin/password-resets` |
| Access tokens | Super Admin | `/api/admin/access-tokens` |
| System controls | Super Admin | maintenance and health/error APIs |
| SEO management | Super Admin | `/api/admin/website/seo` |

## HR portal view inventory

HR views are defined in [careers-admin-page.tsx](../../apps/website/src/pages/careers-admin-page.tsx:38). The URL query parameter `?view=` is synchronized for `leads`, `careers`, `notifications`, and `profile`; `dashboard` is represented by removing the parameter.

| View | Purpose | API |
|---|---|---|
| Dashboard | Vacancy/application statistics | `/api/admin/careers/dashboard` |
| Leads/applications | Search, filter, status, assignment | `/api/admin/careers/applications*` |
| Careers/jobs | Create/edit/publish/close/delete jobs | `/api/admin/careers/jobs*` |
| Notifications | Read HR notifications | `/api/admin/notifications*` |
| Profile | View account details | `/api/admin/careers/profile` |
