# 11 - Workflow Optimization

**Status:** Source-verified plan with one low-risk implementation completed. Other workflow/schema/business-rule changes remain proposed pending review.

## Verified workflows

- **Public quote intake:** `POST /api/quotes` validates, scores, applies idempotency, routes, creates assignment/score history, and notifies in a PostgreSQL transaction. Source: `apps/api/src/routes/submissions.ts`, `apps/api/src/lib/request-routing.ts`.
- **Franchise intake:** `POST /api/franchise-applications` validates, scores, routes, and records the request. The schema supports contact leads; no automatic duplicate matching was found.
- **Lead operations:** `/api/admin/leads*` supports role-scoped listing, status/assignment updates, notes, score overrides, and history. `/api/admin/follow-ups*` supports scheduling and completion.
- **Recruitment:** public jobs and applications use `/api/careers/*`; application submission validates a resume, applies idempotency, routes, and writes status/assignment history. HR uses both `/api/admin/careers/*` and `/api/admin/hr/careers/*` with different session and permission models.
- **Access management:** Super Admin manages internal accounts, custom roles, departments, routing, tokens, password resets, system settings, and offices.
- **Other public operations:** newsletter subscription and tracking-search storage exist. A live carrier tracking integration was not found.
- **Public contact:** office directory is implemented; no public contact-submission route was found despite the `website_enquiries` table.

## Current process and recommended improvements

| Workflow | Current process | Bottleneck / risk | Proposed improvement |
|---|---|---|---|
| Quote/franchise intake | Validate -> score -> route -> notify -> CRM update/follow-up | No approved duplicate-detection rule; unassigned queue visibility and next-action model need strengthening | Add review-only duplicate warnings and visible unassigned/overdue queues after business rules are approved |
| Routing | Manual or automatic, using round-robin, least-workload, or designated employee | Workload count does not include age/effort; no evidence that one strategy is universally correct | Preserve strategies; benchmark and compare assignment outcomes before changing |
| Follow-ups | Assigned owner creates and completes a due-dated follow-up | Overdue is derived, with no scheduled escalation | Add derived overdue views first; automate escalation only with approved thresholds and delivery mechanism |
| Recruitment | Publish job -> receive application -> review/status/assignment -> history/resume | Parallel API surfaces; local storage history differs from DB behavior on no-op updates | Make route contracts explicit; record history only for actual status/reason changes in both stores |
| Account management | Super Admin creates/updates users and roles; deactivation may be blocked by open assignments | No bulk reassignment flow | Add an assignment preview and guarded bulk reassignment only after approval |
| Reporting | Live dashboard counts, follow-up views, activity, and CSV export | Metric definitions may drift; no baseline latency or data-quality measures established | Publish definitions, reconcile exports with dashboard totals, and measure query plans before optimization |
| Contact enquiries | Office listing and contact links are present | `website_enquiries` has no discovered submit route | Confirm required public behavior before introducing a route or changing the public website |

## Implementation completed

The local JSON-backed HR status update path now mirrors the PostgreSQL path: it appends application status history and writes a status-change audit event only when the status or rejection reason changes. Repeated no-op updates no longer add duplicate history/audit entries. The API response and endpoint remain unchanged.

**Affected source:** `apps/api/src/routes/admin.ts`, general HR status update handler for `/api/admin/hr/careers/applications/:id`.

**Database/API change:** None.

## Approval required before implementation

- Status lifecycle changes or database enums.
- New task acceptance/next-action fields.
- Duplicate lead detection/merge behavior.
- Automatic overdue escalations or notifications.
- Changes to routing strategy or assignment criteria.
- Public contact submission behavior.
- MFA, unified authentication, or customer portal.
- Any production data migration, deletion, or retention policy.

## Suggested KPIs

Measure baselines before making claims:

- Quote/franchise/application submit P50/P95 and routing duration.
- Number and age of unassigned requests.
- Pending/overdue follow-up counts and oldest overdue age.
- Lead/application page P50/P95 and query plan.
- Duplicate submissions from idempotency keys.
- Number of assignment changes and time from submission to assignment.
- Dashboard/export count reconciliation.
- Recruitment status transition counts and audit/history consistency.

Never infer employee performance rankings or SLA compliance without an approved definition and complete data.
