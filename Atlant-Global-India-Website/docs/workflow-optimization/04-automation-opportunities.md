# 04 - Automation Opportunities

No automation in this document is implemented.

## 1. Routing on submission

- **Status:** Existing
- **Trigger:** A quote, franchise, or career application is submitted.
- **Business rules:** Active routing rule, automatic/manual mode, eligible active staff in configured department, selected strategy.
- **Permissions:** Public submission; no internal permission at submission. Super Admin configures routing.
- **Execution:** PostgreSQL transaction and local-store branch.
- **Database:** Request row, assignment history, notification.
- **Failure:** Assignment failure must leave a traceable unassigned queue item. Existing transaction behavior should be preserved.
- **Audit:** Assignment source and history are retained.

## 2. Idempotent public submission

- **Status:** Existing for quote and career application; quote and career application use idempotency keys.
- **Trigger:** Repeat POST with same UUID key.
- **Business rules:** Exact key match returns existing reference.
- **Failure:** Invalid key returns 400; database duplicate conflict falls back to existing record.
- **Audit:** Existing submission reference, no duplicate side effects.

**Proposed enhancement:** Add duplicate match review for franchise applications based on approved customer identity rules. Do not merge automatically until approved.

## 3. Lead scoring

- **Status:** Existing
- **Trigger:** Shipping/franchise submission or weight override.
- **Business rules:** `lead-scoring.ts` weights and configured weights.
- **Database:** Lead score fields and score history.
- **Failure:** Invalid configured weights must be rejected with existing validation.
- **Audit:** Override reason and actor supported in PostgreSQL.

**Proposed enhancement:** Recalculate only on explicit score override or configured-weight change; do not recalculate silently and overwrite existing manual context.

## 4. Follow-up overdue detection

- **Status:** Proposed
- **Trigger:** Follow-up due time passes while completion remains null.
- **Business rules:** Due timestamp and assignment; escalation threshold requires approval.
- **Permissions:** Assignee and authorized Admin/Super Admin.
- **Execution:** On-demand query is sufficient as the first phase; a scheduled worker is a later option.
- **Database:** No new table required initially; derived overdue flag.
- **Failure:** Keep manual follow-up list usable; never mark complete automatically.
- **Audit:** Record overdue view/escalation only if it changes state.

## 5. Unassigned request alert

- **Status:** Proposed
- **Trigger:** Incoming request leaves no assignment, or routing rule changes to manual.
- **Business rules:** One queue owner role; age threshold requires approval.
- **Permissions:** Super Admin and optionally routing administrators.
- **Delivery:** In-app notification only until an actual email/SMS integration is configured.
- **Execution:** Create notification in existing submission transaction or dashboard derived query.
- **Failure:** Queue remains visible even if notification creation fails; don't roll back the customer request solely for a notification.
- **Audit:** Assignment history tracks later ownership.

## 6. Account reassignment guard

- **Status:** Existing
- **Trigger:** Account role/status update.
- **Business rules:** Block disable/downgrade when open assigned requests exist.
- **Permissions:** Super Admin.
- **Execution:** Count open leads and applications before mutation.
- **Failure:** Return 409 with open-request count.
- **Audit:** Account update audit retained.

**Proposed enhancement:** A reassignment preview and bulk reassignment workflow should require explicit review.

## 7. Activity and status history

- **Status:** Existing
- **Trigger:** Lead updates, notes, score overrides, career status/assignment changes.
- **Business rules:** Actor and entity ownership.
- **Database:** `activityLogsTable`, `leadInteractionsTable`, `leadScoreHistoryTable`, `careerApplicationStatusHistoryTable`, `requestAssignmentHistoryTable`.
- **Failure:** Mutations and history should be in one transaction for PostgreSQL writes.
- **Audit:** Preserve existing immutable history values.

## 8. Dashboard summaries

- **Status:** Existing
- **Trigger:** Portal dashboard load.
- **Business rules:** Role-aware data scope.
- **Permissions:** `dashboard.view` or assigned reports permission.
- **Database:** Aggregated live counts.
- **Failure:** 503 with a retry state.
- **Audit:** No audit side effect required.

**Proposed enhancement:** Add a single server aggregate response for role-scoped KPI cards and recent items; define cache and invalidation rules first.

## 9. Scheduled reports

- **Status:** Not implemented
- **Trigger:** Business-approved report schedule.
- **Permissions:** `reports.view/export`.
- **Execution:** No infrastructure currently configured.
- **Delivery:** Must have an approved export or delivery mechanism.
- **Failure:** Preserve source data and record report-generation errors.
- **Audit:** Record report type, period, actor/schedule, and export.

The plan does not introduce Redis, queues, cron services, email, or SMS without approval and a demonstrated requirement.
