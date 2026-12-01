# Lab 10: Security audit and threat model

Static security review of the CampusHub backend (`src/`), the patches applied, and what remains open.

> **Status of evidence.** Findings below come from reading the code and from the tests added in this lab. Observed on a real run: `npm run typecheck` passes, `npm test` passes (84 tests, including the new auth, access-control and sanitization tests), `npm run lint` is clean, `npm run e2e` passes (12 of 12 across Chromium, Firefox and WebKit, with the token wiring described in section 4), the client typechecks and lints, and `npm audit --audit-level=high` reports no high or critical advisory after remediation (`docs/security-scan-results.md`). Before that wiring the same E2E suite failed 12 of 12 with 401s, which is the access control working as intended.

## 1. Scope and method

| Item               | Detail                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------------ |
| In scope           | `src/` (routes, controllers, services, models, middleware, config), `docs/openapi.yaml`, CI workflow    |
| Out of scope       | React client behaviour, MongoDB deployment/hardening, TLS termination, infrastructure                  |
| Method             | Manual trace of every request path from route to query, mapped to OWASP Top 10 (2021) categories       |
| Assets             | Reservation records (who booked what, when), resource availability, service availability               |
| Actors             | Anonymous caller; authenticated student acting on another student's data (the main threat); malformed-input sender |
| Entry points       | `GET /resources`, `POST /reservations`, `GET /reservations/user/:userId`, `PATCH /reservations/:id/cancel`, `GET /health` |

## 2. Summary

| ID   | Finding                                                       | OWASP (2021)            | Severity | Status                           |
| ---- | ------------------------------------------------------------- | ----------------------- | -------- | -------------------------------- |
| F-1  | Any caller can cancel any reservation (IDOR)                  | A01 Broken Access Control | High     | **Fixed**                        |
| F-2  | Any caller can read any user's reservations (IDOR)            | A01                     | High     | **Fixed**                        |
| F-3  | No authentication; `userId` taken from the body (impersonation) | A07 Identification and Authentication Failures | High | **Fixed** |
| F-4  | NoSQL operator injection                                      | A03 Injection           | Info     | No exploitable path; **hardened** |
| F-5  | Client can set `status` on create (mass assignment)           | A01 / API3              | Low      | **Open** (contract decision)     |
| F-6  | Framework banner and oversized bodies                         | A05 Security Misconfiguration | Low | **Fixed**                        |
| F-7  | No rate limiting                                              | A04 Insecure Design     | Medium   | **Open** (needs a package)       |
| F-8  | Double-booking race between the overlap check and the insert  | A04                     | Medium   | **Open**                         |
| F-9  | No security headers (`helmet`)                                | A05                     | Low      | **Open** (needs a package)       |
| F-10 | No pagination or duration cap on reservations/lists           | A04                     | Low      | **Open**                         |
| F-11 | Parameter pollution, unhandled exceptions, error leakage      | A03 / A09               | n/a      | Reviewed: already safe           |
| F-12 | Vulnerable dependencies (`mongoose`, `body-parser`, `cross-spawn`) | A06 Vulnerable and Outdated Components | Critical / High | **Fixed** (`npm audit fix`); 18 moderate dev-tooling advisories accepted |

## 3. Findings

### F-1: Cancel any reservation (IDOR), High, fixed

- **Where:** `PATCH /reservations/:id/cancel` (`reservation.service.ts` `cancelReservation`).
- **Before:** no authentication, and the update filter matched only `_id` and `status`. Anyone who knew or guessed a reservation id could cancel it.
- **Fix:** the route is behind `requireAuth`. The service receives the authenticated user id and puts `userId: requesterId` in the `findOneAndUpdate` filter itself, so the ownership check and the write are one atomic operation (no check-then-act gap). If nothing matched, the follow-up lookup returns 404 for an unknown id and 403 for someone else's reservation. The ownership test runs before the "already cancelled" shortcut, so a non-owner cannot learn whether another user's reservation is cancelled.
- **Tests:** `reservation.routes.test.ts` ("access control"), `reservation.service.test.ts` ("ownership").

### F-2: Read any user's reservations (IDOR), High, fixed

- **Where:** `GET /reservations/user/:userId`.
- **Before:** the path parameter was trusted. Changing `student-001` to `student-002` returned that user's bookings.
- **Fix:** `requireAuth`, and the service rejects with 403 unless `:userId` equals the token's subject. The blank-id 400 check still runs first, so existing error behaviour is unchanged.

### F-3: Missing authentication and impersonation, High, fixed

- **Where:** `POST /reservations`; `userId` came from the request body.
- **Before:** anyone could book as any student.
- **Fix:** `requireAuth` verifies an HS256 bearer token (`src/middleware/auth.ts`, `src/services/auth.service.ts`). The body's `userId` is kept for contract compatibility but must equal the verified subject (403 otherwise).
- **Token verification details:** `alg` is pinned to HS256 (so `alg: none` and algorithm-confusion tokens fail), the HMAC is checked before any claim is parsed and compared with `timingSafeEqual`, `sub` must be a non-empty string, `exp` must be a future number, and every failure returns the same 401 message. `JWT_SECRET` is mandatory, at least 32 characters, and checked at startup.
- **Design note:** `auth.ts` authenticates; per-record authorization lives in the service. The lab sketch puts the owner check in the middleware, but that needs the stored reservation and `CLAUDE.md` §2 forbids middleware from touching models.
- **Tests:** `auth.service.test.ts` (forged, swapped, expired, `alg: none`, wrong algorithm, bad claims, malformed) and the "authentication" block in `reservation.routes.test.ts`.

### F-4: NoSQL injection, Info, hardened

- **Audit result:** no exploitable path today. Every value that reaches a Mongoose filter is a string by then: the controller requires `resourceId`, `userId`, `startTime`, `endTime` to be strings (an object such as `{"$ne": ""}` is a 400), `resourceId` and the cancel `id` must match a 24-hex pattern before `new Types.ObjectId`, `status` and `type` are checked against enums, `isAvailable` is parsed from `"true"`/`"false"`, and `userId` from the URL is always a string. Express 5's default query parser is `simple`, so `type[$ne]=x` does not become a nested object.
- **Hardening (defense in depth):** `src/middleware/sanitize.ts` rejects with 400 any body or query key containing `$` or `.`, and `__proto__`, at any depth (iterative scan, so nesting cannot exhaust the stack). It rejects instead of stripping because Express 5 re-parses `req.query` on every access, so a stripped copy cannot be written back, and rewriting a body silently would change its meaning. `express-mongo-sanitize` was not used for that reason and because it would be a new dependency.
- **Limits:** route params are not scanned (they are plain strings and validated in the controller/service). Values are not scanned, only keys; a `$` inside a value falls through to normal validation.
- **Tests:** "input sanitization" in `reservation.routes.test.ts`.

### F-5: Mass assignment of `status`, Low, open

- **Where:** `POST /reservations` accepts `status` (`CreateReservationRequest.status`), so a client can create a reservation as `CONFIRMED`.
- **Impact today:** low, because nothing in the system treats `CONFIRMED` as privileged yet (there is no approval workflow). It becomes a real bypass the moment one exists.
- **Why not fixed here:** the field is part of the published contract and an existing test asserts it persists. Closing it changes a documented behaviour.
- **Recommended fix:** ignore or reject any client-supplied `status` other than `PENDING`, and update `openapi.yaml`, `shared/api.d.ts`, and the test together.

### F-6: Banner and body size, Low, fixed

- `x-powered-by` is disabled (`app.disable("x-powered-by")`), and `express.json` now has an explicit 16 kb limit. Oversized bodies already map to 400 `INVALID_BODY` in the error handler.

### F-7: No rate limiting, Medium, open

- Nothing slows brute-force token guessing, id enumeration, or booking spam. The standard fix is `express-rate-limit`; `CLAUDE.md` §1 requires explicit approval for a new package, so it is left for a decision. A reverse proxy or API gateway rate limit is an alternative.

### F-8: Double-booking race, Medium, open

- `createReservation` checks for an overlap with `exists` and then inserts, as two separate operations. Two concurrent requests for the same slot can both pass the check. Existing tests cover sequential overlaps only.
- **Recommended fix:** make the check and insert atomic (a transaction, or an upsert-style single write), or add a constraint that makes an overlapping insert fail. This is an integrity bug more than a confidentiality one, so it was not folded into the access-control patch.

### F-9: Security headers, Low, open

- No `Content-Security-Policy`, `X-Content-Type-Options`, `Strict-Transport-Security`, and so on. `helmet` is the usual answer and is a new package. The API returns JSON only, so the practical risk is low; HSTS belongs on the TLS terminator anyway.

### F-10: Unbounded lists and durations, Low, open

- `GET /resources` and `GET /reservations/user/:userId` return everything. A reservation may span any time range (including decades), which lets one user block a resource. Add pagination and a maximum duration and booking horizon if the product needs them.

### F-11: Reviewed and already safe

- **Parameter pollution:** repeated `type` or `isAvailable` produce an array, which the controller rejects with 400 (covered by existing tests).
- **Unhandled exceptions:** Express 5 forwards thrown errors and rejected async handlers to `errorHandler`, which returns a generic 500 `INTERNAL_ERROR` with no stack trace or message and logs the detail server-side. `server.ts` catches startup failures.
- **Secrets:** no hardcoded secrets. The Mongo URI and the new `JWT_SECRET` come from the environment with no fallback.

### F-12: Vulnerable dependencies, Critical / High, fixed

- **Found by `npm audit`:** `cross-spawn` (critical, Windows command injection), `body-parser` (high, denial of service via a compressed request body, on the request path through `express.json()`), and `mongoose` (high, four advisories including connection-level `sanitizeFilter` not applied and prototype pollution via `Schema.prototype.virtual()`).
- **Fix:** `npm audit fix` without `--force`, which stays within the declared version ranges.
- **Residual:** 18 moderate advisories in `glob`/`minimatch` under `jest` and `eslint`. They are build-time tooling, and the only available fix downgrades jest, so they are accepted. Details and the raw before/after results are in `docs/security-scan-results.md`.
- **Prevention:** the CI `security` job fails the build on any new high or critical advisory.

## 4. Changes made

| File                                          | Change                                                                          |
| --------------------------------------------- | ------------------------------------------------------------------------------- |
| `src/middleware/auth.ts` (new)                | `requireAuth`, `getAuthenticatedUserId`                                         |
| `src/middleware/sanitize.ts` (new)            | Rejects `$`, `.` and `__proto__` keys in body and query                         |
| `src/services/auth.service.ts` (new)          | `signToken` / `verifyToken` (HS256 on `node:crypto`)                            |
| `src/services/errors.ts`, `errorHandler.ts`   | `UnauthorizedError` (401, with `WWW-Authenticate`), `ForbiddenError` (403), `INVALID_QUERY` |
| `src/services/reservation.service.ts`         | Ownership enforced; requester id is a required argument                         |
| `src/controllers/reservation.controller.ts`   | Passes the authenticated id to the service                                      |
| `src/routes/reservation.routes.ts`            | `requireAuth` on the three reservation routes                                   |
| `src/app.ts`, `src/server.ts`, `src/config/env.ts` | Sanitizer, 16 kb limit, no banner; `JWT_SECRET` required at startup         |
| `eslint.config.js`                            | `eslint-plugin-security` recommended rules for `src/` (tests excluded)          |
| `.github/workflows/ci.yml`                    | New `security` job: `npm audit --audit-level=high`                              |
| `client/src/config/currentUser.ts`, `client/src/api/campushubApi.ts`, `client/src/vite-env.d.ts` | Client sends the bearer token configured in `VITE_CAMPUSHUB_TOKEN` |
| `e2e/support/auth.ts` (new), `e2e/support/start-backend.ts`, `e2e/reservation.spec.ts`, `playwright.config.ts`, `e2e/tsconfig.json` | E2E API runs with a fixed `JWT_SECRET`; browser app and spec API calls carry matching tokens |
| `package.json`, `package-lock.json`           | `eslint-plugin-security` added; `npm audit fix` bumped vulnerable versions      |
| `docs/openapi.yaml`, `README.md`, `CLAUDE.md` | Bearer scheme, 401/403 responses, `INVALID_QUERY`, setup and rules              |

**Contract impact:** `/reservations` routes now return 401/403 and need a bearer token; `INVALID_QUERY` is new. Request and response bodies for successful calls are unchanged.

**Known limitation:** there is still no login endpoint; the client's token is configured out of band and, as a `VITE_*` value, is compiled into the page (development and demo only).

## 5. Verification

Run from the repository root:

```bash
npm run typecheck
npm test                    # includes the new auth, access-control and sanitization tests
npm run lint                # typescript-eslint + eslint-plugin-security
npm audit --audit-level=high  # exits non-zero if any high/critical advisory remains
npm run e2e                 # Playwright; the harness now mints its own tokens
```

Recorded results are in `docs/security-scan-results.md`.

**Lint note:** `security/detect-object-injection` flags `process.env[name]` in `config/env.ts`. It is a false positive (`name` is a literal from the module's own callers, never request data) and is suppressed there with a justifying comment; no other security rule fired on `src/`.

## 6. Residual risk

The three access-control findings (F-1 to F-3) are closed for the backend. The main remaining exposures are F-7 (no rate limit), F-8 (double-booking race), and F-5 (client-settable status). There is also no login endpoint or user store, so token issuance is out of band; a real deployment needs an identity provider or a login flow, token revocation, and secret rotation.
