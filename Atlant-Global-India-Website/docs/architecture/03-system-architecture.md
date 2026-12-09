# 03 - System Architecture

## High-level architecture

```mermaid
flowchart LR
  User[Public visitor / admin user] --> SPA[React + Vite SPA]
  SPA -->|HTTPS /api| Express[Express API server]
  Express --> Validation[Zod validation]
  Validation --> Auth[Session / RBAC middleware]
  Auth --> Logic[Route and library business logic]
  Logic --> Drizzle[Drizzle ORM]
  Drizzle --> PG[(PostgreSQL)]
  Logic -->|LOCAL modes only| JSON[(JSON artifacts)]
  Express --> Static[Built website dist/public]
  Express --> SPA
```

## Component diagram

```mermaid
flowchart TB
  subgraph Frontend
    M[main.tsx]
    A[App.tsx / Wouter]
    P[Public pages]
    AP[Admin portal]
    HP[HR careers portal]
  end
  subgraph API
    I[index.ts]
    X[app.ts middleware]
    R[routes/index.ts]
    AR[admin.ts]
    CR[careers.ts]
    WR[website.ts]
    SR[submissions.ts]
    AUTH[admin-auth.ts]
    RBAC[admin-rbac.ts]
  end
  subgraph Persistence
    DB[database package]
    SCHEMA[Drizzle schema]
    LOCAL[optional JSON stores]
  end
  M --> A --> P
  A --> AP
  A --> HP
  P --> X
  AP --> X
  HP --> X
  I --> X --> R
  R --> AR & CR & WR & SR
  AR --> AUTH --> RBAC
  AR --> DB
  CR --> DB
  SR --> DB
  WR --> DB
  DB --> SCHEMA
  DB --> LOCAL
```

## Request lifecycle

1. React performs an API request using relative `/api` URLs.
2. Vite proxies `/api` to `API_URL` in development.
3. Express applies logging, cookie parsing, CORS, security headers, body limits, and in-process rate limiting.
4. Maintenance middleware can reject public/API traffic before route handling.
5. Route modules validate requests with Zod and run session/permission middleware where applicable.
6. Route logic performs business operations and Drizzle queries or optional local JSON access.
7. Express returns JSON or serves the built SPA; Wouter renders the response.

## Architectural assessment

- Pattern: modular Express monolith plus React SPA.
- Presentation: Wouter routes and React components.
- Frontend state: local component state and browser requests; no global Redux state implementation was identified.
- Business logic: partially extracted into `admin-auth`, `admin-rbac`, `lead-scoring`, `website-system`, and `admin-store`, but substantial logic remains in route/page modules.
- Persistence: PostgreSQL/Drizzle primary; optional local JSON fallback.
- External integrations: no live shipment-tracking provider or mail/SMS provider was identified. Google Maps and social links are outbound links.

## Major implementation files

| Layer | Files |
|---|---|
| Browser entry | [main.tsx](../../apps/website/src/main.tsx:1), [App.tsx](../../apps/website/src/App.tsx:1) |
| Public pages | [site-pages.tsx](../../apps/website/src/pages/site-pages.tsx), [careers-page.tsx](../../apps/website/src/pages/careers-page.tsx) |
| Private UI | [admin-portal-page.tsx](../../apps/website/src/pages/admin-portal-page.tsx), [careers-admin-page.tsx](../../apps/website/src/pages/careers-admin-page.tsx) |
| Express | [app.ts](../../apps/api/src/app.ts:1), [routes/index.ts](../../apps/api/src/routes/index.ts:1) |
| Auth/RBAC | [admin-auth.ts](../../apps/api/src/lib/admin-auth.ts:1), [admin-rbac.ts](../../apps/api/src/lib/admin-rbac.ts:1) |
| Database | [schema/index.ts](../../packages/database/src/schema/index.ts:1), [index.ts](../../packages/database/src/index.ts:1) |
