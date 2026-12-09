# Atlant Global India Architecture

## Workspace

This pnpm workspace contains two runtime applications and shared packages:

- `apps/website`: Vite, React, TypeScript, and Wouter single-page application.
- `apps/api`: Express API and production static-site server.
- `apps/mockup`: separate Vite mockup/preview application; it is not the production website.
- `packages/database`: PostgreSQL connection, Drizzle schema, and SQL migrations.
- `packages/api-spec`, `packages/api-zod`, and `packages/api-client-react`: OpenAPI source and generated packages.
- `tools/scripts`: local run and workspace scripts.

## Runtime entry points and request lifecycle

The browser application starts at `apps/website/src/main.tsx`. `apps/website/src/App.tsx` provides the shared shell, metadata, maintenance checks, and Wouter routes for public pages, the admin portal, and the HR careers workspace. Development requests to `/api` are proxied by Vite to `API_URL` (default `http://localhost:3001`).

The API starts at `apps/api/src/index.ts`, which loads environment configuration, validates `PORT`, and starts the Express application in `apps/api/src/app.ts`. Middleware is applied in this order: request logging, cookie parsing, CORS, security headers, request-body parsers, API error recording, rate limiting, maintenance handling, API routes, API 404 handling, static website serving, SPA fallback, and the final error handler.

`apps/api/src/routes/index.ts` is the route aggregator. It mounts health, admin, careers, website-system, and public-submission routes. `website.ts` owns SEO, maintenance status, telemetry, and database health endpoints; `submissions.ts` owns franchise, quote, newsletter, and tracking submissions. Public endpoints validate request bodies with Zod, apply the existing business rules, and persist submissions through Drizzle or the optional local JSON stores. Admin and HR endpoints use their respective session/token middleware and permission checks before returning or changing protected data.

The normal production deployment builds the website and API, then starts the API. Express serves only `apps/website/dist/public`; API source, environment files, and runtime JSON stores are not placed under that static root. The GitHub Pages workflow is a separate static-only deployment and cannot provide `/api` behavior without a separately hosted API.

## Major user and business flows

- **Public website:** Wouter routes public pages. The Contact page reads managed offices from `GET /api/offices` and falls back to the published static directory if the managed list is unavailable.
- **Quote/franchise submissions:** the website posts to `/api/quotes` or `/api/franchise-applications`; the API validates, scores, assigns, persists, and creates related history/notifications. Quote submissions use an idempotency key and receive a reference number.
- **Newsletter:** `/api/newsletter` validates and stores the email subscription.
- **Tracking:** `/api/tracking` records a tracking search and returns its submitted/default status. There is currently no courier tracking-provider integration in the API.
- **Careers:** `/api/careers/jobs` returns published openings. `/api/careers/applications` accepts a single resume (maximum 5 MB), validates the extension and file signature, then stores the file in PostgreSQL `bytea` or local JSON. HR resume downloads are protected by Careers session/token checks and application permissions.
- **Admin/CRM:** the admin UI calls `/api/admin/*` for account management, role/permission administration, leads, routing, follow-ups, careers, offices, notifications, and system settings.

## Authentication and authorization

Admin bootstrap uses `CAREERS_ADMIN_TOKEN`; account passwords are hashed with Node `scrypt`. Admin sessions are HMAC-signed, eight-hour cookies with `HttpOnly`, `SameSite=Strict`, and `Secure` in production. User session versions allow sessions and tokens to be invalidated. API tokens are random, scoped to permissions, and stored as hashes. Role and permission definitions are implemented in `apps/api/src/lib/admin-rbac.ts`; route-level guards are defined in the admin/auth modules.

HR accounts use an issued activation/access token and account credentials, followed by persisted Careers sessions. Login failures are locked by client hash. HR users are prevented from accessing the general admin session routes, and resume downloads require the relevant HR permission.

## Persistence

PostgreSQL is accessed through the `@workspace/db` package and Drizzle. Schema definitions are centralized in `packages/database/src/schema/index.ts`; migrations are under `packages/database/migrations`. The schema covers users/roles, business leads and quotes, routing/assignment history, offices, notifications, activity/error logs, careers jobs/applications, and resume bytes.

When explicitly enabled for local development, `ADMIN_STORAGE=local` or `CAREERS_STORAGE=local` uses JSON-backed stores under the API process working directory's `artifacts` folder (normally `apps/api/artifacts`). These files may contain personal data and resume contents. They are excluded by `.gitignore`, but are not encrypted or protected by application-level filesystem permissions. Use PostgreSQL for production.

## Security boundaries and known limitations

- The API and database packages are server-side; only the built website directory is served as static content.
- Database operations use Drizzle query builders. Incoming route data is validated, and resume uploads have size, extension, and signature checks.
- `CORS_ORIGIN` defaults to local development origins. If it is explicitly set to an empty/whitespace value, the current CORS configuration reflects any origin while allowing credentials. This behavior was identified but **not changed** in this phased refactor; configure explicit trusted origins.
- Rate limiting is in-process memory and is not shared across multiple API instances.
- Resume signature checks are not a malware scan or full document-format validation.
- `DATABASE_SETUP.md` and `.env.example` previously listed settings not read by this application (`JWT_SECRET`, `API_SECRET`, `SMTP_*`); confirm external consumers before removing those sample values.
- `packages/api-spec/openapi.yaml` currently documents only the health endpoint, so it is not a complete contract for the implemented API.
- No automated test/spec files were found during this review. A dependency vulnerability scan and penetration test were not run.

## Current structure and staged direction

The first structural step keeps the monorepo boundaries and separates route aggregation from route handlers. `apps/api/src/routes/index.ts` mounts the route modules; `website.ts` and `submissions.ts` split public system endpoints from public business submissions. This does not change endpoint paths or request/response behavior.

The larger admin API and website page modules still combine many features. Further work should split those modules incrementally into domain/page modules, extract persistence/business services from HTTP handlers, and add route-level tests before changing authentication, authorization, or data behavior.
