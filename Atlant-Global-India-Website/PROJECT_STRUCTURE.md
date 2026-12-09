# Project Structure

## Current workspace

```text
apps/
  website/                 Vite/React public website and admin/HR browser interfaces
    public/                Static images, icons, and other public website files
    src/
      App.tsx              Shared shell, metadata, maintenance checks, and client routes
      pages/               Public, admin, and careers page implementations
      components/          Shared application and UI components
      data/                Static page and office data
      hooks/               Reusable React hooks
      lib/                 Frontend utilities
  api/                     Express API and production static-site server
    src/
      app.ts               Middleware order and static/SPA serving
      index.ts             API process entry point
      routes/
        index.ts           Route aggregator
        website.ts         Public SEO, maintenance, telemetry, and DB-health routes
        submissions.ts     Public franchise, quote, newsletter, and tracking routes
        health.ts          Health endpoints
        admin.ts           Admin/CRM routes
        careers.ts         Careers and HR routes, including resume upload/download
      lib/                 Authentication, RBAC, local stores, routing, scoring, logging
    artifacts/             Optional local JSON data; private runtime data, not public assets
  mockup/                  Separate Vite mockup/preview app
packages/
  database/                PostgreSQL connection, Drizzle schema, migrations
  api-spec/                OpenAPI source and Orval configuration
  api-zod/                 Generated Zod API types
  api-client-react/        Generated React API client
tools/
  scripts/                 Local run and workspace scripts
docs/                      Architecture and setup documentation
.github/workflows/         Deployment workflows
render.yaml                Render production service
```

The production API serves only `apps/website/dist/public`; `apps/api/src`, `.env`, the database package, and runtime `artifacts` are not served from that directory. The actual local JSON paths resolve from the API process working directory and may be overridden for the admin store with `ADMIN_STORE_PATH`.

## Staged target structure

Keep the current top-level pnpm workspace and package boundaries. Refactor inside the applications in small, verifiable steps rather than moving the database, deployment, or generated package locations.

```text
apps/website/src/
  app/                      Router, shared shell, metadata, app-level providers
  pages/
    public/                 Home, services, quote, tracking, contact, and other public pages
    admin/                  Admin portal pages
    careers/                Public careers and HR administration pages
  features/                 Feature-specific UI and API interactions
  components/               Shared UI and layout components
  data/                     Static content and fallback data
  lib/                      Shared browser utilities

apps/api/src/
  app.ts                    Express middleware and HTTP/static-server composition
  index.ts                  Process startup
  routes/                   Thin HTTP routing and request/response handling
  domain/                   Business services and domain rules, extracted incrementally
  infrastructure/           Database, local storage, logging, and external adapters
  lib/                      Existing shared helpers until each has a clear domain owner

packages/database/          Remains the owner of schema, migrations, and DB connection
packages/api-spec/          Expand to document the implemented API before regenerating clients
```

The route aggregator/public-route separation is the first completed step. The large admin route, admin UI, public page modules, and submission persistence logic remain in their current files; further extraction should follow after focused route/page tests exist. No source folders or runtime data are to be deleted as part of this staged refactor.

## Configuration and deployment

- `package.json` and `pnpm-workspace.yaml` define workspace scripts and package discovery.
- `tsconfig.json` and `tsconfig.base.json` define TypeScript project references.
- `.env.example` contains placeholders; `.env` contains local secrets and must never be copied into public website output or committed.
- `.gitignore` excludes local environment files, dependencies, build output, and JSON runtime data.
- `.github/workflows/` contains the static GitHub Pages workflow; it does not host the API.
- `render.yaml` builds the website and API together and starts the Express server, which serves the built website.
