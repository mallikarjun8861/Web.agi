# 05 - RBAC and Security

## Roles

There is no implemented `sub_admin` enum or role key. The effective hierarchy is:

```mermaid
flowchart TB
  SA[Super Admin - wildcard permission]
  ADM[Administrator]
  SM[Sales Manager]
  HRM[HR Manager]
  HRE[HR Executive]
  EMP[Employee]
  CUSTOM[Custom role]
  SA --> ADM
  SA --> SM
  SA --> HRM
  SA --> HRE
  SA --> EMP
  SA --> CUSTOM
```

The role definitions are in [admin-rbac.ts](../../apps/api/src/lib/admin-rbac.ts:1). The database stores custom role permissions in `admin_roles.permissions`; users link to an `adminRoleKey`.

## General admin authentication

1. Initial setup verifies a private bootstrap token and creates an active Super Admin, subject to setup status.
2. Login accepts email or identifier and password.
3. Passwords use Node `scrypt`.
4. A signed eight-hour session cookie is issued; it is `HttpOnly`, `SameSite=Strict`, and `Secure` in production.
5. Session resolution verifies session version, active status, role, and password-change requirements.
6. Password changes increment session version and invalidate existing sessions/tokens as appropriate.

Implementation: [admin-auth.ts](../../apps/api/src/lib/admin-auth.ts:984).

## HR authentication

HR users may activate with a one-time access code, then log in through `/api/admin/careers/login`. Careers sessions are persisted, HMAC/signed or token based according to implementation, and expire. The portal limits careers-login attempts and lockout duration. It revokes careers sessions on exit/reload handling.

## Permission enforcement

Protected API routes use `requireAdminSession`, `requireSuperAdminRole`, and `requirePermission`; access-token resolution applies role and stored permissions. Key confirmed routes include:

| Group | Enforcement |
|---|---|
| Users/departments/routing/roles/system/SEO | Super Admin session only |
| Shipping/franchise/contact/quotations | Domain permissions |
| Assigned requests | `requests.assigned.view/edit` |
| Offices | `offices.view/create/edit/delete` |
| Careers jobs/applications | `careers.*` and `applications.*` |
| Follow-ups/scoring/reports | Dedicated permissions |
| Notifications/activity | `notifications.*` / `audit.view` |

## Permission matrix

| Capability | Super Admin | Administrator | Sales Manager | HR Manager | HR Executive | Employee |
|---|---|---|---|---|---|---|
| Dashboard | Yes | Yes | Yes | No | No | No |
| Leads/CRM | Yes | Yes | Yes | No | No | Assigned-only |
| Franchise/quotes/shipping | Yes | Yes | Yes | No | No | Assigned-only |
| Follow-ups | Yes | Yes | Yes | No | No | Yes |
| Careers/jobs | Yes | Yes | No | Yes | Yes | Assigned applications |
| Applications | Yes | Yes | No | Full | View/edit/shortlist/reject | Assigned view |
| Reports | Yes | Yes | Yes | No | No | Assigned |
| Offices | Yes | Yes | View | No | No | No |
| Users/roles/routing/system | Yes | No | No | No | No | No |

## Security controls

Confirmed controls:

- Zod validation on public and admin mutations.
- `scrypt` password hashing.
- Signed session cookies and bearer tokens.
- Session version invalidation.
- Permission middleware on protected routes.
- CSRF-resistant `SameSite=Strict` cookies.
- CORS allowlist from configuration.
- Security headers, 1 MB JSON limit, and in-process rate limiting.
- Resume MIME/extension/signature and size checks.
- Public and admin API 404/error handling.

## Confirmed risks and gaps

| Priority | Finding | Reason |
|---|---|---|
| Critical | Secret setup/token values must remain outside source | Bootstrap/session tokens are security roots |
| High | In-process rate limits and lockouts are instance-local | Horizontal instances do not share limits |
| High | Local JSON storage may contain personal and resume data | It is not an encrypted database or backup system |
| Medium | CORS credential behavior is sensitive to configuration | Explicit trusted origins are required |
| Medium | No CSRF token beyond cookie policy was identified | SameSite mitigates but does not replace robust CSRF review |
| Medium | API contract is incomplete | OpenAPI currently does not describe most implemented routes |
| Medium | Resume signature checks are not malware scanning | Upload content may remain untrusted |
