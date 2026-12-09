# 09 - Deployment Architecture

## Render web deployment

[render.yaml](../../render.yaml:1) defines a Node 22 free web service named `agi-web` in Singapore:

- Branch: `main`
- Build: install pnpm dependencies; build website and API
- Start: API server
- Health: `/api/healthz`
- External configuration: database URL and session/bootstrap secrets

The actual API listens on `PORT` and serves `apps/website/dist/public` as static content. Express supplies the SPA fallback for unknown non-API routes.

```mermaid
flowchart TB
  DEV[Developer] -->|push main| GIT[Git repository]
  GIT --> RENDER[Render web service]
  RENDER --> BUILD[Build website + API]
  BUILD --> EXPRESS[Express API server]
  EXPRESS --> STATIC[Built React SPA]
  EXPRESS --> PG[(PostgreSQL: external)]
```

## GitHub Pages deployment

[pages.yml](../../.github/workflows/pages.yml:1) builds only `apps/website` with base path `/Web.agi/`, copies `index.html` to `404.html`, and uploads it to GitHub Pages.

This is a static-only deployment. It does not provide `/api`, PostgreSQL, authentication, maintenance enforcement, or server-side submissions. GitHub Pages cannot be assumed to provide the API-backed features unless they are configured against a separate API endpoint, which is not implemented in this repository.

```mermaid
flowchart LR
  GH[GitHub Pages workflow] --> BUILD[Build SPA only]
  BUILD --> PAGES[Static SPA]
  PAGES -->|Relative /api| UNKNOWN[No API at GitHub Pages]
```

## Development deployment

- Vite runs on `PORT` (default 19167).
- Vite proxies `/api` to `API_URL` (default `http://localhost:3001`).
- API startup requires `PORT`.
- The API loads root `.env` through `dotenv/config` in the entry process.

## Required environment categories

The repository example lists values for server port, environment, CORS, database, bootstrap/session secret, local storage, trust proxy, and optional SMTP values.

Only the application-verified variables used for core operation should be relied on:

| Category | Verified uses |
|---|---|
| Server | `PORT`, `NODE_ENV`, `TRUST_PROXY` |
| CORS | `CORS_ORIGIN` |
| Database | `DATABASE_URL`, `POSTGRES_URL` |
| Authentication | `CAREERS_ADMIN_TOKEN`, `ADMIN_SESSION_SECRET` |
| Local storage | `ADMIN_STORAGE`, `CAREERS_STORAGE` |

Do not commit or document actual values. `JWT_SECRET`, `API_SECRET`, and SMTP settings appear in `.env.example` but were not confirmed as consumed by source code.

## Deployment requirements

- Run PostgreSQL migrations before application startup.
- Set explicit production CORS origins.
- Set strong session/bootstrap secrets.
- Keep `TRUST_PROXY=true` only behind a trusted proxy.
- Use PostgreSQL storage for production.
- Configure health and database health monitoring.
- Configure backup and retention for PostgreSQL, plus PII/resume deletion procedures.
- Build website and API from the same repository revision.
- Ensure static assets and API origin are served consistently.
