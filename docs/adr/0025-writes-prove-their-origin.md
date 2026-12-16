# ADR-0025: A custom write proves its origin, and fails closed without configuration

## Status

Proposed

## Context

Every page under `apps/web/app/api` enforces identity itself: no middleware
sits in front of it, and `currentUserId()` decides who is asking
([auth spec](../specs/auth.md)). Nothing decided where the request came from.
A request that carried the session cookie was trusted no matter which site
sent it.

The session cookie is `SameSite=Lax`, which a browser does not attach to a
cross-site POST. That covers the ordinary form-post case and nothing else:

- SameSite compares *sites*, not origins. Anything that can take over a
  sibling name in the same registrable domain — a subdomain, a shared
  `*.azurecontainerapps.io` label — is same-site, so the cookie travels and the
  write is accepted.
- It is the browser's promise, made on the server's behalf. A client that
  ignores SameSite, an older browser, or a proxy that rewrites cookies is not
  covered.
- A non-browser client can replay a stolen cookie directly. Nothing marks the
  difference between that and the app.

The app already knows where it is served: Auth.js builds its callback URLs
from `AUTH_URL` ([GitHub OAuth spec](../specs/auth/github-oauth.md)). A custom
write can be required to prove the same origin.

## Decision

Every custom write compares the request's `Origin` header with the origin of
the configured `AUTH_URL`, and refuses the request with `403 FORBIDDEN` unless
they match exactly.

- The check runs after `currentUserId()`, so a signed-out caller still gets
  `401` and learns nothing about configuration.
- Missing or unparsable `AUTH_URL`, a non-http(s) scheme, embedded credentials,
  or no `Origin` header: refused. The failure mode is closed, never open.
- Development defaults `AUTH_URL` to `http://localhost:3000`, because
  `pnpm dev` serves there.
- Auth.js's own endpoints are exempt: the library checks its own CSRF token,
  and its redirect callbacks arrive as top-level navigations with no `Origin`.
- The two helpers live in `apps/web/app/api/origin.ts` — route-layer code,
  next to the routes that call them, in the app that owns `Request`.

## Consequences

- The API is same-origin only. `curl`, a future mobile client and every
  integration test must send an `Origin` that matches `AUTH_URL`; the suites
  set it in `vitest.config.ts` and in the affected tests' `beforeAll`.
- A deployment that never sets `AUTH_URL` serves pages and accepts no custom
  write. That is deliberate — silence would leave the app open — so the
  provisioning runbook sets it from the app's ingress address and says what a
  `403 FORBIDDEN` means
  ([provisioning runbook](../runbooks/provision-production.md)).
- A custom domain in front of the app must be added to `AUTH_URL`, and any
  proxy in between must preserve `Origin`. Both are operational facts now, not
  implementation details.
- The same drill that catches a route without `currentUserId()` catches one
  without `trustedWrite()`: `tests/unit/route-protection.test.ts` scans every
  route under `apps/web/app/api` and fails a file that exports a write method
  and never calls the gate. It is what found `alerts/[id]/state/route.ts`, the
  one write route this decision's first pass missed.

## Alternatives considered

- **Rely on `SameSite=Lax` alone.** Free, and already in place; rejected
  because it is scoped to the site and enforced by the client.
- **A double-submit CSRF token.** Stronger in the presence of same-site
  attacks, and independent of the client's SameSite support; rejected for now
  because every write client and every test would carry a token, and the app
  has exactly one origin and one cookie.
- **Compare `Origin` with the request's `Host` / `X-Forwarded-Host`.** No
  configuration to forget; rejected because the app runs behind an ingress
  that sets `AUTH_TRUST_HOST=true`, so `Host` is attacker-influenced on the
  path this check exists to close.
- **`Sec-Fetch-Site`.** Simple and honest about intent; rejected because it is
  Chromium-first, and a missing header would have to be treated as untrusted
  anyway — the `Origin` check is the portable version of the same test.

## See also

- [`docs/specs/auth.md`](../specs/auth.md) — dashboard and write access.
- [`docs/specs/web.md`](../specs/web.md) — the error shape and status codes.
- [`docs/specs/deploy.md`](../specs/deploy.md) — `AUTH_URL` as deployment
  configuration.
- [ADR-0003](0003-dev-identity-stub.md) — identity, the other half of trust.
