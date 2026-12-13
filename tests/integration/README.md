# Integration tests

These tests run against a real Postgres engine, in process, through PGlite
(Postgres compiled to WebAssembly). They need no server, no Docker and no
network.

| File | What it tests |
|---|---|
| `alert-feed-query.test.ts` | `listAlertFeed`, the query behind `/alerts` |
| `auth-callback.test.ts` | GitHub's callback: issuer check, `iss` strip, `access_denied` rewritten to a cancellation notice, cookies preserved |
| `auth-error-notice.test.ts` | The wording the landing page shows after a failed or canceled sign-in |
| `auth-session.test.ts` | Session validation: a live ticket resolves to its owner; forged, expired, voided and missing ones are refused; sign-out deletes the row and clears the cookie with its attributes intact |
| `contact-create.test.ts` | `POST /api/v1/contacts`: creates a primary contact for the current user |
| `contact-edit.test.ts` | `PUT`/`DELETE /api/v1/contacts/[id]`: ownership: a foreign or unknown id is 404 and nothing changes |
| `contact-list.test.ts` | Listing emergency contacts |
| `geocode.test.ts` | `GET /api/v1/geocode`, address lookup |
| `github-email.test.ts` | Only a verified primary GitHub email is accepted for account matching |
| `github-signin.test.ts` | The authorization request (scope, client id, PKCE verifier) and `profile()` building the account |
| `health.test.ts` | `/api/health`: database reachability and facility-source readiness |
| `incident-feed-page-route.test.ts` | `GET /api/v1/incidents/feed` |
| `incident-feed-ui.test.ts` | Search navigation in the Feed tab |
| `incident-feed.test.ts` | Recent incidents for the Feed tab |
| `incident-list.test.ts` | The home feed: active incidents by severity then recency, each with coordinates |
| `incident-routes.test.ts` | `/api/v1/incidents/nearby` and `/[id]`: session required, radius handling, 400/404/500 shapes |
| `incident-summary.test.ts` | The worker's AI summary round |
| `map-incidents-route.test.ts` | `GET /api/v1/incidents`, the map's refresh read |
| `nearby-emergency-services.test.ts` | Nearby facility route: saved-location scoping, session requirement, provider errors |
| `nearby-incident-push.test.ts` | Pushing a new incident to subscribed users nearby |
| `profile-access.test.ts` | Where a user lands depending on whether a phone number is on file |
| `public-feed-ingestion.test.ts` | NWS and 311 ingest: parsing, de-duplication, failures and the 311 age-out |
| `push-subscription.test.ts` | The push subscription routes |
| `report-expiry.test.ts` | `runExpiryRound`, expiring unconfirmed resident reports |
| `report-push-round.test.ts` | `runReportPushRound`, the worker's backstop for resident-report pushes |
| `report-push.test.ts` | `notifyAboutReport`, the push the web app sends for a resident's report |
| `route-auth.test.ts` | Protected routes with no session: 401 in the standard error shape, and no rows written |
| `self-report.test.ts` | `POST /api/v1/incidents`: attribution to the session user, a body-supplied id ignored, coordinate and severity rejection, the signed-out path, a failed coordinate index |
| `session-schema.test.ts` | The `Session` table's shape and its foreign key to `User` |
| `smoke.test.ts` | The PGlite door connects and applies migrations |
| `sos-email.test.ts` | Sending a triggered SOS to emergency contacts by email |
| `sos-resolve.test.ts` | Marking yourself safe, and one active SOS at a time |
| `sos-trigger.test.ts` | `POST /api/v1/alerts`: one EMERGENCY alert plus one pending SMS log per contact, and nothing written on rejection |
| `still-there.test.ts` | `PUT`/`DELETE /api/v1/incidents/[id]/mark`, the "Still there" answers |
| `transcribe.test.ts` | The voice note transcription route |
| `user-location.test.ts` | `POST /api/v1/location`: session required, boundaries, replacement, no leaked store errors |
| `user-profile-completion.test.ts` | `PATCH /api/user/profile`: own account only, phone conflicts, missing user |

Unit tests live in `tests/unit/`. `route-protection.test.ts` there checks that
every API route gets the user from the session.

## Conventions

- Set `PGLITE_DATA_DIR = "memory://"` and clear `DATABASE_URL` **before**
  importing `@project/db`. The client picks its database when the module
  loads.
- Most files stub the auth module (`vi.mock(".../packages/auth/src/auth")`),
  because they test a route, not the session. `auth-session.test.ts` and
  `github-signin.test.ts` don't: they stub `next/headers` instead (see
  `tests/support/next-headers.ts`), so Auth.js, the Prisma adapter and the
  database all run for real.
- No test touches the network. If a test would make a real request when the
  code under test broke, it should assert that `fetch` was never called.
- PGlite doesn't support `pg_notify`, so anything that needs it needs a real
  Postgres connection or a mock.
