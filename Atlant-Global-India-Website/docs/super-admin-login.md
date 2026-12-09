# Super Admin sign-in

## Routes and API

- User-type selection: `/login`
- Login page: `/super-admin/login`
- Super Admin dashboard: `/super-admin`
- Ordinary Admin dashboard: `/user` (`/admin` redirects here)
- Login endpoint: `POST /api/admin/auth/super-admin/login`
- Existing session check: `GET /api/admin/auth/me`
- Existing logout: `POST /api/admin/auth/logout`

The selector groups only the existing authentication entry points: Super Admin uses `/super-admin/login`, Administrator/Sales Manager/Employee and other business roles use `/user`, and HR Manager/HR Executive accounts use `/hr/careers`. These links do not grant or change access; each existing login and server-side role check remains authoritative.

The login request contains `identifier`, `password`, and the Cloudflare Turnstile `captchaToken`. The API verifies the CAPTCHA with Cloudflare before checking the credentials. Credentials are checked against the existing admin-user store and its existing scrypt password hashes. The account must be active and have both `isSuperAdmin` enabled and the `super_admin` role key. Other account roles receive the same generic sign-in failure response.

On success, the API issues the existing `agi_admin_session` HttpOnly cookie and returns only `{ "ok": true }`; the browser then opens `/super-admin`. This route uses the existing dashboard with an additional Super Admin session check, while `/user` is the ordinary Admin entry point. The `/login` page links to each existing role-specific sign-in, and existing sign-in pages link back to `/login`. The legacy `/admin` frontend route redirects to `/user`; API routes remain under `/api/admin`. Existing Super Admin-only API routes continue to enforce `requireSuperAdminRole` on the server. Logout uses the existing endpoint and session-version invalidation; Super Admin sessions return to `/super-admin/login`, while ordinary Admin sessions remain on the `/user` sign-in flow.

The ordinary Admin login endpoint rejects accounts marked Super Admin or assigned the `super_admin` role; Super Admin credentials must use the dedicated CAPTCHA-protected login.

## Turnstile configuration

Create a Cloudflare Turnstile widget for the domains serving this site, then configure:

| Variable | Where | Purpose |
| --- | --- | --- |
| `VITE_TURNSTILE_SITE_KEY` | Website build environment | Public widget key. It is embedded in the browser bundle and is not a secret. |
| `TURNSTILE_SECRET_KEY` | API runtime environment | Private key used only by the API to verify challenge tokens. Never expose it to Vite or the browser. |
| `TURNSTILE_EXPECTED_HOSTNAME` | API runtime environment (recommended) | Optional exact hostname check, e.g. `admin.example.com`; leave empty for local/test configurations. |
| `TURNSTILE_TEST_MODE` | API local development only | Set to `true` only with Cloudflare's dummy test keys. It is ignored in production. |

Use the root `.env.example` for API variables and `apps/website/.env.example` for the public widget key. Vite reads the public key from `apps/website/.env` or the website build environment; the API reads its runtime variables from the server environment (the root `.env` in local development). For production, set the site key before building the frontend and set the secret at API runtime; do not commit real keys.

For local development, Cloudflare's dummy keys work on `localhost` without creating a widget:

- `VITE_TURNSTILE_SITE_KEY=1x00000000000000000000AA`
- `TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA`
- `TURNSTILE_TEST_MODE=true`
- Leave `TURNSTILE_EXPECTED_HOSTNAME` empty with these dummy keys.

The test-mode exception for the dummy response (which has no action and reports `example.com`) is disabled whenever `NODE_ENV=production`. Never use dummy keys or enable test mode in production. Alternatively, use real development keys and allow the local hostname on the widget. The site key must be available when Vite builds the app. If either key is missing or Cloudflare verification cannot be reached, sign-in fails closed and displays an unavailable message. Invalid, expired, reused, or wrong-action challenge tokens are rejected; the widget is reset so the user can try again.

## Request protection

The login endpoint is limited by the existing API rate limiter to five requests per minute per client IP. That limiter is in process memory, so separately scaled API instances maintain separate counters. The CAPTCHA widget and token verification use Cloudflare; the API also forwards the request IP to Cloudflare when available. The API requires HTTPS for this endpoint in production and sends `Cache-Control: no-store`; the existing admin session cookie remains HttpOnly, SameSite=Strict, Secure in production, and eight hours in duration.

## Verification

Run from the monorepo root:

```powershell
pnpm --filter @workspace/api-server typecheck
pnpm --filter @workspace/api-server test
pnpm --filter @workspace/atlant-global-india typecheck
pnpm --filter @workspace/atlant-global-india build
```

Full successful sign-in requires valid Cloudflare keys, a reachable Turnstile verification service, and an existing Super Admin account. No default account or production credential is created by this feature.
