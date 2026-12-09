# 03 - Optimized Workflows

## Workflow principles

1. Preserve all existing API endpoints and public website behavior.
2. Every operational request has owner, status, history, and next action.
3. Add automation only after the business rule and failure behavior are approved.
4. Authorization is checked again at mutation time.
5. History and audit records are written with the data change, where possible.

## A. Customer enquiry to completion

### Proposed lifecycle

```mermaid
flowchart TD
  Submit[Validated public submission] --> Deduplicate[Duplicate review]
  Deduplicate -->|No match or approved as new| Score[Score and classify]
  Score --> Route[Resolve routing rule]
  Route --> Assign[Assign or leave unassigned]
  Assign --> Notify[Create system/audience notification]
  Notify --> Accept[Owner accepts optional]
  Accept --> Work[In progress]
  Work --> FollowUp[Next action/follow-up]
  FollowUp --> Work
  Work --> Pending[Waiting for information]
  Pending --> Work
  Work --> Verify[Admin verification where required]
  Verify --> Close[Close and audit]
```

**Existing pieces retained:** Zod validation, lead scoring, routing, status lists, history, notifications.

**Proposed fields:** Accepted timestamp, next-action timestamp/note, waiting reason, closure reason. These are recommendations, not implemented migrations.

**Ownership:** Assigned employee; if unassigned, routing queue owner/Super Admin.

**Next action:** A clear due timestamp and optional follow-up record.

**Closure:** Only approved terminal statuses and required closure note.

**API changes:** Avoid breaking `/api/quotes` or `/api/franchise-applications`. Add optional fields to existing PATCH endpoints only after approval.

## B. Lead routing

```mermaid
flowchart LR
  Incoming[Incoming quote/franchise/application] --> Active{Routing active?}
  Active -->|No| Queue[Unassigned queue]
  Active -->|Yes| Mode{Automatic mode?}
  Mode -->|No| Queue
  Mode -->|Yes| Eligible[Active staff in department]
  Eligible --> Strategy{Strategy}
  Strategy --> Round[Round robin]
  Strategy --> Least[Least open workload]
  Strategy --> Named[Designated employee]
  Round --> Validate[Validate and persist]
  Least --> Validate
  Named --> Validate
  Validate --> History[Assignment history]
```

**Keep existing strategies by default:** least-workload is the proposed initial default only if explicitly approved; this plan does not claim a current organization-wide default.

**Manual reassignment:** Display employee, department, office, previous assignee, and open workload. Block reassignment of open requests to inactive or wrong-department users.

**Unassigned monitoring:** Introduce queue totals and oldest-unassigned duration. Business thresholds must be approved.

## C. Employee task management

**Recommended list:** New, due today, overdue, waiting, completed.

**Recommended lifecycle:** `assigned -> accepted -> in_progress -> waiting_for_customer -> follow_up_due -> completed -> closed`.

The existing CRM statuses remain supported as external reporting labels until a canonical mapping is approved.

**User actions:** open assigned request; update status; add note; complete/schedule follow-up; mark waiting reason.

**Admin actions:** reassign; escalate; verify closure; report exceptions.

**Database extension, subject to approval:** task lifecycle is better represented as a dedicated workflow record or explicit optional fields rather than inferred only from lead status.

## D. Recruitment workflow

```mermaid
sequenceDiagram
  participant HR as HR User
  participant API as Careers API
  participant DB as PostgreSQL
  participant Candidate as Candidate

  Candidate->>API: Submit application + resume
  API->>DB: Validate job, deduplicate, route
  DB-->>Candidate: Reference number
  HR->>API: Review assigned application
  HR->>API: Reviewing
  HR->>API: Shortlist
  HR->>API: Interview coordination status
  HR->>API: Hired or rejected
  API->>DB: Status history + audit
```

**Existing status values retained:** `new`, `reviewing`, `shortlisted`, `rejected`, `hired`.

**Not claimed:** No email/SMS provider or interview calendar integration exists.

**Proposed review improvements:** Bulk status update where permission permits, saved filters, assigned application queue, status counts, overdue review queue.

**Candidate communication:** Manual until a configured delivery mechanism exists.

## E. Account lifecycle

```mermaid
stateDiagram-v2
  [*] --> Created
  Created --> Active: activate
  Active --> PasswordChangeRequired: temporary credential/reset
  PasswordChangeRequired --> Active: password changed
  Active --> Disabled: deactivate
  Disabled --> Active: reactivate after reassignment
  Active --> Closed: approved deletion
```

**Existing protections retained:** Employees cannot be disabled or lose Employee role while open assignments exist. Self-disable/downgrade is blocked. Super Admin access is restricted.

**Proposed optimization:** Account creation wizard shows department/office/role together and warns on incompatible combinations. Token and session revocation actions remain visible in a single security panel.

## F. Reporting and monitoring

**Existing metrics can be reported from real records:**
- Open and terminal shipping/franchise leads
- Hot/warm/cold lead counts
- Pending follow-ups
- Active jobs and application counts
- Status counts by recruitment stage
- Unassigned requests
- Assigned/open requests per employee
- Overdue follow-ups
- Assignment history
- Login, account, maintenance, and activity logs

**Proposed metric rules:** Live counts, explicit date ranges, status filters, role scope, and an export source matching the dashboard source.

**Avoid until approved:** employee performance rankings, revenue forecasts, SLA compliance scores, and conversion percentages without agreed data completeness and definitions.
