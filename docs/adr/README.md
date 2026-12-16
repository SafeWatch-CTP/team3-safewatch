# Architecture decision records

Each ADR records one decision: the context, the option chosen, and its known
tradeoffs. An accepted ADR is never edited. To change a decision, write a new
ADR that supersedes it.

## Index

| # | Title | Status |
|---|---|---|
| 0001 | [Monorepo with pnpm workspaces + Turborepo](0001-monorepo-turbo.md) | Accepted |
| 0002 | [Subagent permission model — granular bash allowlist](0002-subagent-permission-model.md) | Accepted |
| 0003 | [Dev identity stub with env-flagged production guard](0003-dev-identity-stub.md) | Accepted |
| 0004 | [Prisma as ORM](0004-prisma-orm.md) | Accepted |
| 0005 | [PGlite for tests, three-door client](0005-pglite-tests.md) | Accepted |
| 0006 | [Bytes in blob storage, name in DB](0006-blob-storage.md) | Accepted |
| 0007 | [Postgres LISTEN/NOTIFY for live SSE](0007-pg-notify-sse.md) | Accepted |
| 0008 | [Azurite seam for local Azure dev](0008-azurite-seam.md) | Accepted |
| 0009 | [Validation + queries live in a web-only domain package](0009-domain-web-only.md) | Accepted |
| 0010 | [Reviewer-agent lifecycle and authority](0010-reviewer-agent-lifecycle.md) | Accepted |
| 0011 | [Ideation pipeline + @research subagent](0011-ideation-pipeline.md) | Accepted |
| 0012 | [Upstash Redis as a cloud dependency with no local stand-in](0012-upstash-redis-cloud-dependency.md) | Proposed |
| 0013 | [The platform's readiness probe decides when a revision gets traffic](0013-readiness-probe-gates-traffic.md) | Proposed |
| 0014 | [Migrations run in a Container Apps Job before each deploy](0014-migrate-in-a-container-apps-job.md) | Proposed |
| 0015 | [A local fixture and configurable OpenStreetMap facility provider](0015-emergency-facility-data-provider.md) | Accepted |
| 0016 | [A local fixture and configurable Photon address lookup](0016-address-lookup-provider.md) | Proposed |
| 0017 | [Web Push with VAPID keys from the environment](0017-web-push-notifications.md) | Proposed |
| 0018 | [The worker runs as a scheduled Container Apps Job](0018-worker-on-a-schedule.md) | Proposed |
| 0019 | [Relationship is not carried by color on the contacts list](0019-relationship-color-on-contacts.md) | Proposed |
| 0020 | [SOS reaches emergency contacts over SMTP, off by default](0020-sos-email-provider.md) | Proposed |
| 0021 | [The web app keeps one replica running](0021-web-app-always-on.md) | Proposed |
| 0022 | [Resident-report pushes are sent from the web app, after the response](0022-report-push-from-the-web-app.md) | Proposed |
| 0023 | [The desktop shell — a full-height rail, and screens that state their own width](0023-the-desktop-shell.md) | Accepted |
| 0024 | [A validation error may name the field it is about](0024-validation-errors-may-name-the-field.md) | Proposed |
| 0025 | [A custom write proves its origin, and fails closed without configuration](0025-writes-prove-their-origin.md) | Proposed |
| 0026 | [Proximity voting is paused; the reporter closes their own report](0026-proximity-voting-paused.md) | Proposed |
| 0027 | [The error contract adds 410 for a retired endpoint and 429 for a rate limit](0027-retired-and-rate-limited-statuses.md) | Proposed |
