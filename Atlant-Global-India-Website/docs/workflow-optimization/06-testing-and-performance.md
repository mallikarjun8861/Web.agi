# 06 - Testing and Performance

## Testing strategy

## Test layers

1. **Schema validation:** Zod rejection for malformed public, HR, and admin inputs.
2. **Authorization:** Super Admin, Admin, HR, Employee, anonymous, and invalid sessions.
3. **Row ownership:** Employees cannot read or mutate another employee's assigned request.
4. **Transactions:** Submission creates request, assignment, score/status history, and notification atomically.
5. **Idempotency:** Repeated quote/application submissions return the same reference.
6. **Status/history:** Only approved transitions and actor reasons are retained.
7. **Pagination:** Offset/limit correctness, total count, and no duplicate rows.
8. **Local parity:** Local JSON behavior matches PostgreSQL behavior for in-scope workflow outcomes.
9. **Resume:** Extension, signature, size, permission, and download behavior.
10. **Error handling:** 400/403/404/409/503 responses and UI recovery.

## Permission matrix to test

| Role | Expected scope |
|---|---|
| Super Admin | System-wide management and routing |
| Administrator | Configured CRM/HR permissions |
| HR Manager/Executive | Careers and applications only within granted permissions |
| Sales Manager | Department/CRM permissions and assignments |
| Employee | Assigned requests, assigned applications, follow-ups, assigned reports |

Tests must include custom permissions and forbidden fallback behavior.

## Workflow test cases

### Submission
- Valid quote creates one lead and one reference.
- Invalid idempotency key is rejected.
- Repeat key returns the original reference.
- Franchises, quotes, and applications use their correct routing rule.
- Manual routing leaves a visible unassigned request.
- Automatic routing honors eligible staff and department.

### Lead lifecycle
- Status update preserves history.
- Note is owner-visible and stored.
- Reassignment records previous/next assignee.
- Assigned-only user cannot edit assignment fields.
- Inactive department/office/assignee is rejected.

### Follow-up
- Pending, completed, and overdue filters reconcile.
- Only assignee/authorized actor can complete an assigned follow-up.
- Completion does not alter the lead owner.

### HR
- Only published, open jobs accept applications.
- Resume signature mismatches are rejected.
- Rejected status requires a reason.
- Shortlisted/rejected/hired permissions are checked.
- Resume download is denied outside permission scope.

### Account management
- Self-disable/downgrade is denied.
- Open assignments block employee deactivation.
- Deleting or deactivating a protected account is denied.
- Session invalidation follows account/session version changes.

## Performance KPIs

No baseline numbers are claimed until tests run.

| KPI | Measurement |
|---|---|
| Submission latency | P50/P95 for quote, franchise, and application POST |
| Assignment latency | P50/P95 for routing inside submission transaction |
| Lead list latency | P50/P95 for filtered 25/100-row pages |
| Dashboard load | P50/P95 API response time |
| Follow-up load | P50/P95 with pending/overdue filter |
| Career application load | P50/P95 for first 50/100 records |
| Database query time | Drizzle/SQL measured per endpoint |
| Duplicate submissions | Count of repeated idempotency keys |
| Unassigned requests | Real count, by request type |
| Overdue follow-ups | Real count and oldest overdue age |
| Lead assignment steps | Count of UI actions and API calls |
| Task completion steps | Count of UI actions from assignment to closure |
| Page transitions | Count before completing the primary task |

## Database validation

- Use `EXPLAIN ANALYZE` on measured lead, follow-up, assignment, and career queries.
- Verify indexes for:
  - assigned user + status + created date
  - follow-up assignee + completion + due date
  - career application assignee/status/created date
  - routing department/active
- Confirm no migration alters public status values or deletes existing records.

## Error and accessibility checks

- Loading, empty, and failure states in Admin/HR portals.
- Keyboard operation for bulk and mutation actions.
- Clear inline validation and HTTP error messages.
- Responsive table and form behavior.
- Public website remains visually unchanged.
