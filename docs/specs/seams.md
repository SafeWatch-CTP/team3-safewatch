---
type: infrastructure
---
# Seams — the unifying pattern

The same shape appears across every cloud dependency in this project:

```
local dev:  a stand-in (emulator, stub, env flag)
production: the real thing (Azure, real auth, etc.)
```

The stand-in is the default. Production is a single environment variable away.
This is called the **seam pattern** — a deliberate cut point where local and
production behavior diverge, controlled by configuration, not code branches.

## Instances

| Subsystem | Local stand-in | Production | Env var / switch |
|---|---|---|---|
| Database (tests) | PGlite (in-memory) | — | `PGLITE_DATA_DIR` flag |
| Database (dev) | Local Postgres via `apps/db-server/` | Azure Postgres | `DATABASE_URL` |
| Blob storage | Azurite | Azure Blob Storage | `AZURE_STORAGE_CONNECTION_STRING` |
| Queue | Azurite | Azure Storage Queue | `AZURE_STORAGE_CONNECTION_STRING` |
| Identity | Auth.js GitHub OAuth + database sessions | Same session-backed auth | `GITHUB_ID`, `GITHUB_SECRET`, `AUTH_SECRET` |
| Redis (geo index) | **None** — exception, see ADR-0012; tests use an in-memory fake | Upstash Redis | `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` |
| Nearby emergency facilities | Bundled NYC demo fixture | Configured Overpass endpoint | `SAFETY_FACILITIES_OVERPASS_URL` |
| Address lookup (geocoding) | Bundled NYC demo fixture | Configured Photon endpoint | `GEOCODER_PHOTON_URL` |
| Web Push | Off: the control says push isn't set up, the worker sends nothing | Browser push services, signed with our VAPID keys | `WEB_PUSH_PUBLIC_KEY` + `WEB_PUSH_PRIVATE_KEY` + `WEB_PUSH_SUBJECT` |
| SOS email to contacts | Off: the dispatch round sends nothing and its logs stay `PENDING` | Any SMTP server: a provider's, or a mail account with an app password | `SMTP_URL` + `EMAIL_FROM` |
| AI gateway (summaries, voice note transcription) | Deterministic stand-ins: a summary built from the incident's own fields, a fixed transcript, no network call | An OpenAI-compatible gateway | `SUMMARY_API_KEY` + `SUMMARY_BASE_URL` + `SUMMARY_MODEL` + `TRANSCRIBE_MODEL` |

## Design intent

- **No code branches.** The seam is never an `if (isLocal)`. The stand-in and
  the real thing implement the same interface, and the configuration chooses
  which one the SDK connects to.
- **Default to running.** `pnpm dev` starts the local stand-ins (Postgres,
  Azurite); GitHub sign-in requires OAuth app credentials.
- **Safe by default.** Identity comes from a verified provider identity and a
  database-backed session. Client-supplied user ids are never trusted.
- **Explicit configuration.** Azure Blob and Queue share
  `AZURE_STORAGE_CONNECTION_STRING`; the database has its own
  (`DATABASE_URL`); identity uses `GITHUB_ID`, `GITHUB_SECRET`, and
  `AUTH_SECRET`.

## ADRs

- [ADR-0005](../adr/0005-pglite-tests.md) — PGlite as the test-database seam.
- [ADR-0008](../adr/0008-azurite-seam.md) — Azurite as the blob/queue seam.
- [ADR-0003](../adr/0003-dev-identity-stub.md) — the original identity stub.
- [auth](auth.md) — the current session-backed identity contract.
- [ADR-0012](../adr/0012-upstash-redis-cloud-dependency.md) — Upstash Redis,
  the one cloud dependency with no local stand-in.
- [ADR-0015](../adr/0015-emergency-facility-data-provider.md) — local demo
  fixture with a configured Overpass provider in deployment.
- [ADR-0016](../adr/0016-address-lookup-provider.md) — local address
  fixture with a configured Photon provider in deployment.
- [ADR-0017](../adr/0017-web-push-notifications.md) — Web Push off by
  default, on with a VAPID key pair.
- [ADR-0020](../adr/0020-sos-email-provider.md) — SOS email over SMTP, off by
  default, with no local mail server as a stand-in.

## Adding a new seam

1. Write the stand-in (emulator, stub, env guard).
2. Default to the stand-in.
3. Require one env var to swap to production.
4. Add a health check or probe that tells the user if the stand-in is down.
5. Write an ADR capturing the decision.
6. Add a row to this table.