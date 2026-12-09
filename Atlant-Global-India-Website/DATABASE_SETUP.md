# Atlant Global India Database Setup Guide

This project already includes a backend API layer and a Drizzle-based database package. The intent is to keep the frontend separate from the database and route all business data through the API layer.

## 1. Prerequisites

Install PostgreSQL 16 or newer and confirm the server is running locally or on your staging/production host. Use Node.js 22 to match the production deployment configuration.

Required tools:
- PostgreSQL client
- Node.js 22
- pnpm
- A terminal with access to the project root

## 2. Create the database

Connect to PostgreSQL and create a database named `atlant_global_india`.

```bash
createdb atlant_global_india
```

If you are using a password-based configuration, create a user and grant privileges.

```sql
CREATE USER postgres WITH PASSWORD 'your_password';
ALTER USER postgres WITH SUPERUSER;
GRANT ALL PRIVILEGES ON DATABASE atlant_global_india TO postgres;
```

## 3. Configure environment variables

Copy the sample configuration and fill in the real values.

```bash
cp .env.example .env
```

For database-backed operation, set `DATABASE_URL` (or `POSTGRES_URL`). The API process also requires `PORT`. Set `CAREERS_ADMIN_TOKEN` for initial Super Admin bootstrap and `ADMIN_SESSION_SECRET` for signing admin sessions. `NODE_ENV`, `CORS_ORIGIN`, `TRUST_PROXY`, and `LOG_LEVEL` control runtime behavior; set `TRUST_PROXY=true` only when the API is behind a trusted reverse proxy.

`ADMIN_STORAGE=local` or `CAREERS_STORAGE=local` enables local JSON-backed development storage instead of PostgreSQL. Local JSON files are private runtime data and are not an appropriate production database. The sample file also contains `JWT_SECRET`, `API_SECRET`, and `SMTP_*`; the current application source does not read those variables. Do not treat them as required unless another deployment integration uses them.

Example:

```env
PORT=3001
NODE_ENV=development
DATABASE_URL=postgresql://postgres:your_password@localhost:5432/atlant_global_india
CORS_ORIGIN=http://localhost:19167,http://localhost:5173
CAREERS_ADMIN_TOKEN=replace_with_a_long_random_secret
ADMIN_SESSION_SECRET=replace_with_a_different_long_random_secret
TRUST_PROXY=false
```

## 4. Run database migrations

From the workspace root, apply the schema migrations in order:

```bash
psql "$DATABASE_URL" -f packages/database/migrations/001_initial_schema.sql
psql "$DATABASE_URL" -f packages/database/migrations/002_add_services_activity_logs.sql
psql "$DATABASE_URL" -f packages/database/migrations/003_add_careers.sql
psql "$DATABASE_URL" -f packages/database/migrations/004_admin_crm.sql
psql "$DATABASE_URL" -f packages/database/migrations/005_admin_rbac.sql
psql "$DATABASE_URL" -f packages/database/migrations/006_admin_security_controls.sql
psql "$DATABASE_URL" -f packages/database/migrations/007_website_maintenance_monitoring.sql
psql "$DATABASE_URL" -f packages/database/migrations/008_franchise_applications.sql
psql "$DATABASE_URL" -f packages/database/migrations/009_submission_references_and_careers_history.sql
psql "$DATABASE_URL" -f packages/database/migrations/011_careers_hr_auth_sessions.sql
psql "$DATABASE_URL" -f packages/database/migrations/012_careers_account_activation.sql
psql "$DATABASE_URL" -f packages/database/migrations/013_departments_and_request_routing.sql
```

The migrations create the core website tables, Careers resume storage, CRM/admin tables, Super Admin/RBAC fields, admin security controls, website maintenance/error monitoring, franchise application support, and Careers HR sessions. Migration 005 seeds built-in roles and enforces a single Super Admin. Migration 006 adds forced password changes, per-user API-token metadata, and password-reset history. Migration 007 adds activity results and sanitized website error logs. Migration 012 adds one-time HR account activation and credential-based HR sessions. Migration 013 adds departments, employee department/branch links, per-form request routing, and assignment history; it also backfills departments from existing user records and seeds manual routing defaults for quote, franchise, and job applications.

The schema includes:
- users
- contact_leads
- quote_requests
- website_enquiries
- newsletter_subscribers
- tracking_searches
- careers_jobs
- career_applications
- lead follow-ups, interaction history, score history, request assignment history, notifications, settings, routing rules, departments, and managed offices

## 5. Set up the admin portal

Start the API with a long, unique `CAREERS_ADMIN_TOKEN` and an available PostgreSQL database. Visit `/admin` and use the bootstrap token once to create the first Super Admin account. For an existing installation with an administrator already created, sign in and use **Claim Super Admin** with the bootstrap token; only one claim is accepted. Keep the token private.

The portal uses individual accounts, password hashes, and an HttpOnly, SameSite session cookie. Login accepts either the account email or employee/User ID. Super Admins can create accounts, assign built-in/custom roles, edit permissions, disable accounts, and reset non-Super-Admin passwords by entering a new password twice (minimum 12 characters). The reset requires an authenticated Super Admin session, takes effect immediately, and does not require the account's current password; share the new password securely because email delivery is not configured. Per-user API tokens are separately hashed, scoped to permissions the account already has, and shown only once. They cannot authenticate as Super Admin. Sign-out, password changes/resets, and account role/status changes invalidate applicable sessions and tokens. System roles and Super Admin protections cannot be removed through the portal.

The `/hr/careers` workspace is separate from Super Admin access. HR staff use a one-time activation code followed by their User ID/email and password; after activation, future sign-ins use credentials only. Activation consumes the code. HR lead views contain job applications only; business leads and business follow-ups are not available in the HR workspace.

For local development only, set `CAREERS_STORAGE=local` or `ADMIN_STORAGE=local` to use JSON-backed data under the API process working directory's `artifacts` folder (normally `apps/api/artifacts`). `CAREERS_STORAGE=local` also enables the admin JSON store. This mode is intended for development and testing only; it is not a production substitute for PostgreSQL, does not share state across API instances, and stores application and resume data in files that are not encrypted by the application.

The Super Admin **System controls** view configures public-site maintenance, displays API/database health, filters and resolves sanitized error logs, and shows maintenance history. Maintenance returns HTTP 503 with `Retry-After` for public pages and APIs while keeping admin and health routes reachable. The control center reports backups and external uptime monitoring as **not configured** until a real provider is integrated; it does not trigger backups or claim external availability.

## 6. Start the backend API

```bash
cd apps/api
pnpm install
pnpm run build
pnpm run start
```

To start both the API and website together from the workspace root, run:

```bash
bash tools/scripts/run-project.sh
```

The website is available at `http://localhost:19167` and the API at
`http://localhost:3001`. The API requires pnpm and a configured `.env` file. PostgreSQL is required when using database-backed storage. On Windows, `run-project.bat` starts the API and website development server together.

Core public API routes include:
- `GET /api/healthz`
- `GET /api/db-health`
- `GET /api/maintenance-status`
- `POST /api/telemetry/errors`
- `GET /api/offices`
- `GET /api/website/seo`
- `POST /api/franchise-applications`
- `POST /api/quotes`
- `POST /api/newsletter`
- `POST /api/tracking`
- `GET /api/careers/jobs`
- `POST /api/careers/applications`

The public Contact page displays office/contact information; there is no `POST /api/contact` route. Admin routes cover authentication, users and roles, leads, routing, follow-ups, Careers, offices, notifications, and system settings.

The server also exposes:
- `GET /api/admin/auth/me`
- `POST /api/admin/auth/login` (email or employee/User ID and password)
- `PATCH /api/admin/auth/profile`
- `POST /api/admin/auth/password`
- `POST /api/admin/auth/claim-super-admin`
- `GET /api/admin/password-resets` (Super Admin)
- `POST /api/admin/password-resets` (Super Admin; requires target account, matching new passwords of at least 12 characters, and reset reason)
- `GET /api/admin/access-tokens` (Super Admin)
- `POST /api/admin/access-tokens` (Super Admin; returns token once)
- `POST /api/admin/access-tokens/:id/rotate` (Super Admin; re-authentication required)
- `DELETE /api/admin/access-tokens/:id` (Super Admin; requires current password)
- `GET /api/admin/roles` (Super Admin)
- `POST /api/admin/roles` (Super Admin)
- `PATCH /api/admin/roles/:key` (Super Admin)
- `DELETE /api/admin/roles/:key` (Super Admin)
- `GET /api/admin/users` (Super Admin)
- `GET /api/admin/system/health` (Super Admin)
- `GET /api/admin/system/maintenance` (Super Admin)
- `PUT /api/admin/system/maintenance` (Super Admin; requires current password)
- `GET /api/admin/system/errors` (Super Admin)
- `POST /api/admin/system/errors/:id/resolve` (Super Admin)
- `GET /api/admin/assignees` (authorized assignment roles)
- `GET /api/admin/dashboard`
- `GET /api/admin/leads`
- `GET /api/admin/notifications`

The HR Careers workspace is available at `/admin/careers` (also `/hr/careers`). `CAREERS_ADMIN_TOKEN` is for the initial Super Admin bootstrap, not routine HR sign-in. A Super Admin issues the HR user's access/activation token; the HR user activates with that token and their account credentials, then signs in with credentials. Resume files are limited to 5 MB and stored in PostgreSQL when database storage is enabled; downloads require an authenticated and authorized HR session.

## 7. Connect the frontend to the API

The frontend should call the backend API instead of writing directly to the database. The current UI is already structured to support this via secure API requests with graceful mailto fallbacks in cases where the backend is unavailable.

## 8. Backup and recovery plan

Recommended practice:
- Daily automated postgres dump
- Weekly backup verification
- Monthly restore drill
- Retain backups for 30–90 days depending on business needs

Example backup command:

```bash
pg_dump -U postgres -h localhost -d atlant_global_india > backup.sql
```

## 9. Security checklist

- Never hardcode credentials in frontend code
- Never expose database credentials in public repos
- Validate every incoming request
- Restrict admin access behind authentication
- Keep the initial admin bootstrap token private and rotate it after first use
- Use individual admin accounts; disable accounts when access is no longer needed
- Run the API behind HTTPS in production
- Use environment variables for secrets
- Log errors without including secrets or passwords

## 10. Maintainability

The schema is centralized in `packages/database/src/schema/index.ts`, migrations are stored in `packages/database/migrations`, and the API routes live under `apps/api/src/routes`.

This makes future expansion easier for:
- admin dashboard
- CRM lead management
- customer login portal
- reporting and analytics
- service management features
