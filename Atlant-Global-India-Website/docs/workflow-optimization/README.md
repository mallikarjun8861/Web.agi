# Workflow Optimization Documentation

This documentation set records the **actual inspected implementation** and proposes a prioritized, approval-gated optimization plan. It does not modify application behavior.

## Scope

- Public website behavior is in scope for analysis only; no public UI or UX redesign is proposed.
- Internal Admin, HR, and Employee portals are the intended optimization surface.
- Existing API URL paths are preserved unless a later approved change demonstrates a necessity.
- Local JSON storage is documented as a development fallback, not as a replacement for PostgreSQL in production.

## Status convention

- **Existing**: implemented and found in source.
- **Proposed**: recommended change requiring review and approval.
- **Implemented**: changed in this repository. No items are marked implemented in this plan.

## Documents

1. [Existing Workflows](./01-existing-workflows.md)
2. [Workflow Bottlenecks](./02-workflow-bottlenecks.md)
3. [Optimized Workflows](./03-optimized-workflows.md)
4. [Automation Opportunities](./04-automation-opportunities.md)
5. [Implementation Plan](./05-implementation-plan.md)
6. [Testing and Performance](./06-testing-and-performance.md)

## Primary source areas inspected

- API route aggregator: `apps/api/src/routes/index.ts`
- Admin and CRM routes: `apps/api/src/routes/admin.ts`
- Careers and HR routes: `apps/api/src/routes/careers.ts`
- Public submissions: `apps/api/src/routes/submissions.ts`
- Routing: `apps/api/src/lib/request-routing.ts`
- Lead scoring: `apps/api/src/lib/lead-scoring.ts`
- RBAC: `apps/api/src/lib/admin-rbac.ts`
- Local storage: `apps/api/src/lib/admin-store.ts`
- Internal portal UI: `apps/website/src/pages/admin-portal-page.tsx`
- Careers portal UI: `apps/website/src/pages/careers-admin-page.tsx`
- Database schema: `packages/database/src/schema/index.ts`
