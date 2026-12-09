# Atlant Global India - Architecture Documentation

This folder documents the application as implemented in the repository. It distinguishes confirmed source behavior from unknown deployment details.

## Documents

1. [Project overview](01-project-overview.md)
2. [Page inventory](02-page-inventory.md)
3. [System architecture](03-system-architecture.md)
4. [Database design](04-database-design.md)
5. [RBAC and security](05-rbac-and-security.md)
6. [API documentation](06-api-documentation.md)
7. [System workflows](07-system-workflows.md)
8. [Technical assessment](08-technical-assessment.md)
9. [Deployment architecture](09-deployment-architecture.md)
10. [Proposed design verification](10-design-verification.md)

## Primary entry points

- Website: [apps/website/src/main.tsx](../../apps/website/src/main.tsx)
- Routing and shared shell: [apps/website/src/App.tsx](../../apps/website/src/App.tsx)
- API startup: [apps/api/src/index.ts](../../apps/api/src/index.ts)
- Express application: [apps/api/src/app.ts](../../apps/api/src/app.ts)
- Route aggregator: [apps/api/src/routes/index.ts](../../apps/api/src/routes/index.ts)
- Database schema: [packages/database/src/schema/index.ts](../../packages/database/src/schema/index.ts)
