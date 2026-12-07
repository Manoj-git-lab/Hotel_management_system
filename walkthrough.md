# Security Summary

### Reviewed Files
- Server entry and middleware: `server.ts`
- Authentication and token utilities: `server/auth.ts`
- Database schema and migrations: `server/db.ts`
- Core API routes: `server/routes.ts`
- ISO compliance API routes: `server/complianceRoutes.ts`
- Translation AI route: `server/ai.ts`
- Client session and UI components: `src/App.tsx`, `src/components/AccountSettingsPanel.tsx`, `src/components/AdminWorkspace.tsx`, `src/components/ManagerWorkspace.tsx`, `src/components/GuestWorkspace.tsx`, `src/components/HousekeepingWorkspace.tsx`, `src/components/SafeImage.tsx`
- Dependencies and build configuration: `package.json`, `bun.lock`

### Issues Resolved

| Issue | Severity | Location | Fix Summary |
| --- | --- | --- | --- |
| Transitive vulnerability in unused dependency (`@grpc/grpc-js` via `firebase`) | High | `package.json`, `bun.lock` | Removed unused `firebase` package; dependency audit now reports zero vulnerabilities across 349 packages. |
| Missing token revocation on sign-out, password change, suspension, and hotel offboarding | High | `server/db.ts`, `server/auth.ts`, `server/routes.ts`, `src/App.tsx`, `src/components/AccountSettingsPanel.tsx` | Added `token_version` column with non-destructive migration, 24h session TTL, unique `jti`, server-side `/api/auth/logout`, token rotation on password change, immediate token invalidation on account toggle or hotel reassignment, and blocking staff access when assigned hotel is suspended. |
| Missing Content-Security-Policy, HSTS, proxy IP trust, and API JSON 404 handler | Medium | `server.ts` | Enabled `trust proxy`, set environment-appropriate CSP (`default-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, Google Fonts & safe image sources) without breaking iframe embedding, added production HTTPS HSTS, and added explicit JSON 404 handling for unmatched `/api/*` paths. |
| Unused unauthenticated AI endpoints and unrate-limited translation endpoint | Medium | `server/ai.ts` | Removed dead `/api/ai/chat` and `/api/ai/analyze-image` routes and applied IP-based rate limiting to `/api/ai/translate`. |
| Unescaped SQL `LIKE` wildcards, permissive URL/type coercion, and compliance checklist tampering | Medium | `server/routes.ts`, `server/complianceRoutes.ts` | Escaped `%`, `_`, and `\` with `ESCAPE '\'` in search filters; replaced loose `String(...)` casts with strict string-type checks and explicit length bounds; tightened image URL validation via `new URL()` and disallowed control/quote characters; locked `checklist_total` against client modification. |
| Single-key login rate limiting vulnerable to distributed credential guessing | Medium | `server/auth.ts`, `server/routes.ts` | Enhanced `createRateLimiter` with custom key extraction and added per-account limiting alongside per-IP limiting on `/api/auth/login`. |
| Stale image error state and stale React callback dependency | Low | `src/components/SafeImage.tsx`, `src/components/AdminWorkspace.tsx` | Reset `failed` state when `src` changes in `SafeImage` and converted hotel selector assignment in `AdminWorkspace` to a functional state update. |

### Safeguards Verified

| Area | Protection | Verified In |
| --- | --- | --- |
| Password Storage | Salted `scrypt` password hashing and constant-time comparison (`crypto.timingSafeEqual`) | `server/auth.ts`, `server/app.test.ts` |
| SQL Execution | Parameterized `?` prepared statements across all queries and escaped `LIKE` wildcards | `server/routes.ts`, `server/complianceRoutes.ts`, `server/app.test.ts` |
| Authorization & Tenant Isolation | Role enforcement (`requireRole`) plus `hotel_id` scoping for managers and housekeeping staff and `guest_id` scoping for guests | `server/auth.ts`, `server/routes.ts`, `server/complianceRoutes.ts`, `server/app.test.ts` |
| Atomic Booking Integrity | `BEGIN IMMEDIATE` transactions prevent concurrent double-booking of physical rooms | `server/db.ts`, `server/routes.ts`, `server/app.test.ts` |
| Client Token Handling & XSS | Session tokens stored strictly in React component memory (`useState`), never `localStorage`/`sessionStorage`; React JSX auto-escaping with zero `dangerouslySetInnerHTML` | `src/App.tsx`, `src/components/*` |

## PoC Verification

### 1. Dependency Vulnerability Removal (`firebase` -> `@grpc/grpc-js`)
- **Scenario:** Transitive gRPC library pulled in by an unused Firebase client dependency exposed the project to known security advisories.
- **Trace:**
  1. Verified zero runtime imports of `firebase` across `src/` and `server/`.
  2. Removed `"firebase"` from `package.json` and `bun.lock`.
  3. Executed `bun audit` -> returned `No vulnerabilities found (checked 349 packages)`.

### 2. Session Revocation & Password Rotation Enforcement
- **Scenario:** A previously issued Bearer token could remain valid for up to 7 days after a user signed out, changed their password, or had their account suspended.
- **Trace:**
  1. Signed in/registered as `session.audit@example.com` and obtained `initialToken`.
  2. Invoked `POST /api/auth/logout` with `Authorization: Bearer <initialToken>` -> `200 OK`, incrementing `users.token_version` in SQLite.
  3. Replayed `GET /api/auth/me` with `initialToken` -> rejected with `401 Session expired or revoked. Please sign in again.`.
  4. Logged back in, called `PATCH /api/account/password` -> returned `200 OK` with a rotated `token`; replaying the pre-change token returned `401`, while the rotated token succeeded (`200 OK`).
  5. Admin called `PATCH /api/admin/users/:id/toggle` -> guest token immediately rejected with `403`; after reactivation, the pre-suspension token remained rejected (`401`).
  6. Admin suspended Hotel 2 (`PATCH /api/admin/hotels/2/status` `{ status: 'suspended' }`) -> Hotel 2 manager request to `GET /api/manager/dashboard` returned `403 Your assigned hotel property is currently suspended.`.

### 3. Input Validation, SQL `LIKE` Escaping & Compliance Integrity
- **Scenario:** Crafted search wildcards (`%`), object-typed JSON fields (`{}`), `javascript:`/`data:text/html` image URLs, or lowered `checklist_total` values could bypass filters or validation.
- **Trace:**
  1. Sent `GET /api/hotels?city=%25` and `GET /api/admin/users?q=' OR '1'='1` -> returned `200 OK` with `0` matched rows (wildcards escaped via `ESCAPE '\'`).
  2. Sent `POST /api/auth/login` with object-typed `email` -> rejected with `400`.
  3. Sent `POST /api/admin/hotels` with `image_url: "javascript:alert(1)"` and `POST /api/manager/room-types` with `image_url: "data:text/html,<script>alert(1)</script>"` -> both rejected with `400 Invalid image URL scheme.`.
  4. Sent `PUT /api/admin/compliance/:id` with `checklist_total: 1` -> rejected with `400 Checklist total cannot be modified.`.
  5. Sent `POST /api/ai/chat` -> returned `404 API endpoint not found.` in JSON.

### 4. Security Headers & Brute-Force Rate Limiting
- **Scenario:** Unprotected endpoints lacked browser CSP protection and per-account brute-force throttling.
- **Trace:**
  1. Requested `GET /api/health` -> verified `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, absence of `X-Powered-By`, and absence of `X-Frame-Options` (preserving embedded preview support).
  2. Enabled rate limiting in test (`STAYEASE_DISABLE_RATE_LIMIT=0`) and sent repeated failed login requests for `ratelimit.probe@example.com` -> limiter triggered `429 Too Many Requests` with `Retry-After` header.
