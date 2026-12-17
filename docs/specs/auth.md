---
type: infrastructure
---
# Identity — the auth subsystem

Who the current user is, and how every server entry learns it.

## Session-derived identity

- Auth.js v5 with the Prisma adapter stores GitHub accounts and database
  sessions in Postgres.
- GitHub is the only provider. The app requests `read:user` and `user:email`;
  account creation requires GitHub's verified primary email.
- Identity comes from the session only. The client never supplies a user id.
- `currentUserId()` returns the session user's id or throws
  `AuthenticationRequiredError`; protected API handlers return 401.
- Session data includes the user's id and phone number for access routing.
  Both come from the user row the adapter loads with the session, so
  resolving a session costs no query beyond the adapter's own lookup.
- Auth.js callback endpoints and `/api/health` are public. Profile completion
  and dashboard access are governed by
  [GitHub sign-in and profile completion](auth/github-oauth.md).
- Configure `GITHUB_ID`, `GITHUB_SECRET`, and `AUTH_SECRET`; local development
  also sets `AUTH_TRUST_HOST=true`. The OAuth callback URL is
  `http://localhost:3000/api/auth/callback/github`.

## Constraints & decisions

- One provider (GitHub); more is out of scope.
- GitHub email lookup must succeed and return a verified primary email before
  Auth.js creates or links an account.
- The GitHub callback validates the provider's `iss` value before passing the
  OAuth response to Auth.js, whose current OAuth response validator does not
  accept GitHub's issuer value for this non-OIDC provider configuration.
- Auth.js owns OAuth callback validation, CSRF/state checks, and session
  cookie issuance. The app never handles provider access tokens as sessions.
- A `signIn` callback refuses a browser an under-13 answer has marked.
  It runs before the adapter creates a user, so a refused sign-in writes no
  row.
- Cookie handling is the library's default: nothing overrides `cookies` in
  the Auth.js config, so the session cookie is `HttpOnly`, `SameSite=Lax`,
  `Path=/`, and `Secure` whenever the app is served over https.
- `packages/auth` exposes two entry points. `@project/auth` (`index.ts`) is
  the identity seam and never imports `next-auth`, so it loads outside a
  request context; `@project/auth/auth` is the Auth.js instance and its
  handlers. `index.ts` never re-exports `./auth`, and `currentUserId()`
  reaches the instance through a dynamic import for the same reason.
- Provider access tokens land in `Account.access_token` and nothing reads
  them after sign-in. A GitHub OAuth App issues non-expiring tokens, so
  `refresh_token` and `expires_at` stay null and there is no refresh path.
- Roles/admin, and account deletion and export on request: future work with
  a privacy doc. The one deletion that exists is the under-13 deletion in
  [GitHub sign-in and profile completion](auth/github-oauth.md).

## Verify

- `pnpm test`, `pnpm typecheck` and `pnpm build` pass.
- **Session drill** — `pnpm vitest run tests/integration/auth-session.test.ts`
  presents a cookie and asserts the decision: a live session token resolves
  to its owner, while a forged, expired, deleted or missing one is refused.
  It also signs out and asserts the `Session` row is gone and the cookie
  cleared. The lookup, the Prisma adapter and the database all run for real;
  only the request is stubbed.
- **Sign-in drill** — `pnpm vitest run tests/integration/github-signin.test.ts`
  asserts the authorization request asks GitHub for `read:user user:email`
  only, stores a PKCE verifier, and builds the account from a verified
  primary email.
- **Route drill** — `pnpm vitest run tests/unit/route-protection.test.ts`
  fails if any route under `apps/web/app/api` omits `currentUserId()` and is
  not on its public allowlist, and if any route that exports a write method
  omits `trustedWrite()`. There is no middleware, so every route enforces
  identity and origin itself. `tests/integration/route-auth.test.ts` asserts a
  signed-out caller gets 401 and no rows are written, and
  `tests/integration/user-profile-completion.test.ts` asserts the origin gate
  refuses an unset, unparsable and mismatched `AUTH_URL`.
- **Manual drill** — with GitHub credentials configured, sign in and confirm
  in devtools that the session cookie is `HttpOnly` and a `Session` row
  exists; sign out and confirm the row is gone. The OAuth handshake itself
  is not covered by a test, because it requires GitHub.

## Dashboard and write access

Dashboard pages and APIs require a nonblank phone number on the session
(`currentUserId()`). A session without one gets `401` from dashboard APIs and
is sent home to `/signup` from pages. Profile completion is the only route
that asks for the onboarding exception, `currentUserId("onboarding")`.

A custom write — every `POST`, `PUT`, `PATCH` and `DELETE` under
`apps/web/app/api` except Auth.js's own handler — proves where it came from:
its `Origin` must equal the origin of the configured `AUTH_URL`. Development
defaults that to `http://localhost:3000`. The check runs after the session is
resolved, so a signed-out caller still gets `401` and learns nothing about
configuration. A missing header, a different origin, or a missing,
unparsable, non-http or credential-bearing `AUTH_URL` refuses the write with
`403 FORBIDDEN`: the failure mode is closed
([ADR-0025](../adr/0025-writes-prove-their-origin.md)). A proxy in front of
the app preserves `Origin`, and a custom domain is reflected in `AUTH_URL`
(`docs/specs/deploy.md`).

## Legacy retirement

`POST /api/v1/auth/register` answers `410 GONE` to every caller, and
`allowDangerousEmailAccountLinking` is off, so a GitHub identity is never
merged into an existing account by a matching email. No route verifies or
writes a password, and the user queries omit the column, so a stored hash is
not evidence that the account's email was ever verified: nothing infers
`isPhoneVerified` from one.

`User.password` and the rows that still hold a hash stay in place. Clearing or
dropping the column is a separate change with its own append-only migration;
until then the application writes `null` there and reads nothing from it.

## Key decisions

- [ADR-0003](../adr/0003-dev-identity-stub.md) — rationale for the original
  development identity stub.
- [ADR-0025](../adr/0025-writes-prove-their-origin.md) — why a custom write
  must prove its origin, and why unset configuration refuses writes.
- [GitHub OAuth and profile completion](auth/github-oauth.md) — sign-in and
  onboarding behavior.
