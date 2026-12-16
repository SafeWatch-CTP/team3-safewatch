---
type: infrastructure
---
# Web app — shell, health, and server standards

The Next.js app (`apps/web/`) carries three cross-cutting contracts that hold
on every branch, for every feature.

## Health endpoint

- `GET /api/health` returns the database status and the selected emergency
  facility and address-lookup sources. Sample mode reports
  `safetyFacilities: { source: "sample", status: "ok" }` and
  `geocoder: { source: "sample", status: "ok" }`; a configured Overpass or
  Photon endpoint reports `status: "configured"`. It returns 503 when the
  database is unreachable, either sample fixture is invalid, or either
  configured endpoint URL is invalid. It never contacts Overpass or
  Photon, so an external provider outage does not gate app traffic.
- **Unauthenticated and dependency-light, forever** — probes must never be
  blocked by the thing they're probing. Deploy probes, uptime checks, and the
  "stop the database and watch" demo all point here.

## Async honesty (UI standard)

- Every async region has three states: loading (skeleton), empty (with a
  primary action), error (retry card that refetches). Sections stream in their
  own Suspense boundaries — no full-page spinners. "Try again" leaves with
  the retry card, so focus moves to the section that replaces it (its
  skeleton, then its content), never to the top of the page.
- Quick actions apply optimistically and roll back with an explanatory toast.
- Errors surface; they are never silently swallowed.

## Server entry standard (the ritual)

Every route handler and Server Action, in order:
1. derive identity (see [auth](auth.md)) →
2. validate with the shared Zod schema (`packages/domain`) →
3. query scoped by the derived user →
4. act →
5. map errors →
6. revalidate.

- One error shape everywhere: `{ error: { code, message } }` with
  400 validation / 401 no session / 403 not permitted / 404 absent-or-foreign
  / 409 conflict / 410 retired endpoint / 429 rate limited. Prisma mapped:
  P2002→409, P2025→404.
- A `400 VALIDATION_ERROR` may add `field`: the top-level request-body key
  its `message` is about (`{ error: { code, message, field } }`). It is
  optional, present only when the first failing issue concerns one body key,
  and never a list; clients must work without it. Routes that carry it: the
  contact routes. See [ADR-0024](../adr/0024-validation-errors-may-name-the-field.md).
- **Foreign resources return 404, not 403** — existence is not confirmed to
  non-owners.
- A custom write whose `Origin` is missing or differs from the configured
  public origin is refused with `403 FORBIDDEN`, after the session is
  resolved, so a signed-out caller still gets 401. Unset configuration refuses
  every such write. See [ADR-0025](../adr/0025-writes-prove-their-origin.md).
- `410 GONE` retires an endpoint that no longer exists for anyone: today
  registration, which GitHub sign-in replaced. It is not an authorization
  answer, so it carries no `404`-style existence guarantee.
- `429 RATE_LIMITED` answers a write the caller has sent too often, and
  carries `Retry-After` in seconds. Both statuses: see
  [ADR-0027](../adr/0027-retired-and-rate-limited-statuses.md).
- Raw errors and stack traces never reach a client.

## Verify

- The integration suite exercises one happy + one sad path per endpoint.
- `curl` the health endpoint with the db up and down.

## Key decisions

- [ADR-0003](../adr/0003-dev-identity-stub.md) — identity stub + production guard.
- [ADR-0009](../adr/0009-domain-web-only.md) — schemas/queries live in `packages/domain`.
- [ADR-0024](../adr/0024-validation-errors-may-name-the-field.md) — a validation error may name its field.
