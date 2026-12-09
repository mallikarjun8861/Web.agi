# 05 - Implementation Plan

## Approval gate

Major business-rule, state-machine, schema, and public-website changes require explicit approval. This plan implements no workflow changes.

## Phase 1 - Baseline and test coverage

**Objective:** Lock existing behavior before optimization.

1. Inventory public submission and internal mutation endpoints.
2. Add focused integration tests for authentication, permission boundaries, routing, idempotency, and status history.
3. Capture baseline API latency and database query plans.
4. Verify local and PostgreSQL parity for every workflow in scope.
5. Record no-data and error states.

**Exit criteria:** Existing behavior is documented and reproducible; no secret or PII values are included in test fixtures.

## Phase 2 - Safety improvements

**Priority:** P0

1. Resolve contact-enquiry implementation ambiguity.
2. Consolidate status definitions in a shared server module without changing existing values.
3. Add transaction tests for request and application creation.
4. Add missing authorization tests for cross-user lead/application access.
5. Add resume retention/deletion policy review.

**Exit criteria:** State and permission behavior has one source of truth and tests prove unauthorized access is blocked.

## Phase 3 - Task visibility

**Priority:** P1

1. Add derived overdue and unassigned views.
2. Add next-action and acceptance fields only after approval.
3. Optimize "My Requests" to surface new/due/overdue/waiting items.
4. Add follow-up completion with required outcome note if approved.
5. Preserve lead and careers status fields.

**Exit criteria:** An Employee can open assigned work and identify the next action without page-jumping.

## Phase 4 - Routing and assignment

**Priority:** P1

1. Preserve existing routing strategies.
2. Add an unassigned queue and assignment preview.
3. Surface workload and department mismatch before manual reassignment.
4. Confirm duplicate criteria and add review-only duplicate warnings.
5. Benchmark least-workload queries and add indexes if explained.

**Exit criteria:** Every request has a clear owner or visible unassigned state; reassignment creates history.

## Phase 5 - Recruitment parity

**Priority:** P1

1. Choose the canonical HR API route while retaining compatibility.
2. Add interview-stage fields only after business approval.
3. Add assigned-only application queue filters.
4. Add bulk status actions only with explicit permission and confirmation.
5. Keep manual communication until a delivery integration exists.

**Exit criteria:** HR work is visible in one queue with status history and assignment history.

## Phase 6 - Reporting and database efficiency

**Priority:** P1/P2

1. Document metric definitions.
2. Replace repeated dashboard queries with server-side aggregates if benchmarks justify it.
3. Add composite indexes from measured query plans.
4. Add CSV export total/has-more tests.
5. Define report scopes and date ranges.

**Exit criteria:** Dashboard and export totals reconcile, and report data uses only existing fields.

## Phase 7 - UX operational polish

**Priority:** P2

1. Improve internal navigation and in-view loading states.
2. Combine repeated loads in an approved view contract.
3. Improve empty states and mutation error recovery.
4. Preserve public website routes and design.

**Exit criteria:** Internal portal meets accessibility and responsive checks without redesign.

## Rollback strategy

- Deploy backend changes behind existing endpoints.
- Add additive schema fields with null/default values.
- Do not remove status values or old routes in the first release.
- Revert UI module changes independently from database migrations.
- Destructive data operations require separate approval and a verified backup.
