# 01 - Project Overview

## 1. Purpose

Atlant Global India is a customer-facing logistics website with public marketing, quote, tracking, franchise, careers, office-directory, and private operational portals.

## 2. Verified technology stack

| Area | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite 7, Wouter |
| UI | Tailwind CSS 4, Lucide, React Icons, Radix-oriented components, Recharts |
| Forms/state | React Hook Form, Zod, React state/effects |
| Backend | Node.js 22, Express 5, TypeScript |
| API validation | Zod |
| Database | PostgreSQL |
| Database access | Drizzle ORM, `pg` |
| Authentication | HMAC-signed HTTP-only cookies, API bearer tokens, Node `scrypt` |
| Logging | Pino/Pino HTTP |
| Build | pnpm workspaces, esbuild API bundle, Vite website build |
| Deployment | Render web service configuration; GitHub Pages static workflow |

Evidence: [package.json](../../package.json), [apps/website/package.json](../../apps/website/package.json), [apps/api/package.json](../../apps/api/package.json), [pnpm-workspace.yaml](../../pnpm-workspace.yaml), [render.yaml](../../render.yaml).

## 3. Workspace structure

| Package | Responsibility |
|---|---|
| `apps/website` | Production React SPA |
| `apps/api` | Express API and static website host |
| `apps/mockup` | Separate mockup/preview application, not the production entry |
| `packages/database` | PostgreSQL pool and Drizzle schema |
| `packages/api-spec` | OpenAPI source and generated package configuration |
| `packages/api-zod` | Generated Zod schemas |
| `packages/api-client-react` | Generated React API client package |
| `tools/scripts` | Workspace run and maintenance scripts |

## 4. Runtime entry points

- Browser entry: [main.tsx](../../apps/website/src/main.tsx:1)
- Shared page shell and routes: [App.tsx](../../apps/website/src/App.tsx:687)
- API entry: [index.ts](../../apps/api/src/index.ts:1)
- Express middleware: [app.ts](../../apps/api/src/app.ts:1)
- Route modules: [routes/index.ts](../../apps/api/src/routes/index.ts:1)

## 5. Implemented modules

1. Public company and service pages
2. Quote submission
3. Shipment tracking audit
4. Franchise applications
5. Newsletter subscription
6. Careers and public job applications
7. Office/branch directory
8. Admin authentication and bootstrap
9. Users, roles, departments, and routing
10. CRM leads, scoring, assignments, follow-ups, and reports
11. Careers HR workspace
12. Maintenance, SEO, activity, notifications, error monitoring, and access tokens

## 6. Current architectural style

The main application is a modular monolith with a React SPA and a shared Express process. The backend is route-module oriented, but route files currently contain significant validation, persistence, and business logic. PostgreSQL is the production persistence target. Optional JSON stores support local mode and are not a peer production database.

## 7. Implemented roles

The implemented role model is not a simple four-tier Super Admin/Admin/Sub-Admin/User hierarchy:

- **Super Admin**: single-`isSuperAdmin` account; unrestricted and session-only for super-admin controls.
- **Administrator**: legacy `admin` role mapped to custom role permissions.
- **Sales Manager / HR Manager / HR Executive / Employee / custom roles**: staff accounts with permission arrays.
- **Public customer**: no authenticated account model in the existing portal.
- **No distinct Sub-Admin role is implemented**. Sub-admin-like restrictions are represented by custom permission sets and the Employee role.

## 8. Routes

The Wouter router defines 13 explicit route entries, including 12 named page routes plus the not-found fallback. Count: 10 public routes, 3 private route aliases/views (including two careers aliases), and one fallback.
