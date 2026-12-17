---
type: infrastructure
---
<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:e46214ae46972b520a609d9c7e0b26a257f482e57c6bdca57bc30f58e203aeed -->

# Deploy — merges to main ship themselves

Shipping is a merge, not a ritual performed by someone who remembers the steps.

## Behavior

- CI builds the web app's image (the **only** place images are built) from
  `apps/web/Dockerfile` and pushes it to GHCR, tagged with the commit SHA.
  Contributor laptops never need docker.
- On main, `.github/workflows/deploy.yml` builds the image, runs the
  migrate job on it, and only if that succeeds starts a new Azure Container
  Apps revision from the same image. The app runs in single-revision mode with a readiness probe on
  `GET /api/health` (503 when the database or the facility, address-lookup or Web Push configuration is unhealthy): the platform
  moves traffic to the new revision only once that probe passes, and the
  old revision serves until then. A revision that never becomes ready never
  takes traffic.
- The workflow waits for the new revision to become the latest *ready*
  revision and goes red if it doesn't within about five minutes. It refuses
  to deploy at all if the app isn't in single-revision mode, has no
  HTTP readiness probe for `/api/health` on the web container’s serving
  port (the ingress target port), or has no migrate job. TCP probes and
  other HTTP paths are rejected.
- Migrations run once per deploy, before the revision, in a Container Apps
  Job (`<app>-migrate`, manual trigger, no retries) that starts the web
  image with `apps/migrate` as its command. A failed migration turns the
  workflow red and no revision is created. The web container only serves;
  it never migrates.
- The worker runs on its own schedule, not with the deploy: a Container Apps
  Job (`<app>-worker`, `*/5 * * * *`, no retries) starts the same web image
  with `apps/worker/src/once.ts` as its command. Each execution runs one
  round each of ingest, report push, summaries, expiry, geo cleanup
  ([github-oauth](auth/github-oauth.md)) and SOS email, in that order, and
  exits ([ADR-0018](../adr/0018-worker-on-a-schedule.md)). A round that
  throws is logged and the rounds after it still run; the execution then
  exits non-zero, so it reads as Failed. A deploy points the job at the new
  image and never waits for it: the readiness gate covers the web app, which
  is what serves.
- The long-running `apps/worker/src/index.ts` is for `pnpm dev` only. It
  polls a job queue that only Azurite serves, and production has no storage
  account behind it. The one job the web app queues, `sos.triggered`,
  therefore has no consumer in production. With `SMTP_URL` and `EMAIL_FROM` set on the
  worker job, an SOS email still goes out on an execution's sweep, within
  that sweep's 100-log batch and 15-minute staleness cap
  ([sos-email](alerts/sos-email.md)). Without them the logs stay `PENDING`.
  A queue call that fails is logged, and the request it follows still
  succeeds.
- The web app sends a resident report's pushes itself, after the report's
  `201` is sent; the worker's report-push round is a backstop sweep for
  users a send never reached. It does not retry a user whose alert was
  already recorded, even as `PENDING` or `FAILED`
  ([ADR-0022](../adr/0022-report-push-from-the-web-app.md),
  [nearby-incident-push](alerts/nearby-incident-push.md)).
- Secrets (`DATABASE_URL`, `AUTH_SECRET`, `GITHUB_ID`, `GITHUB_SECRET`,
  `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`) live in Container
  Apps secrets, referenced by env vars (`secretref:`); the migrate job
  holds its own copy of `database-url`, and so does the worker job, together
  with the Upstash pair and whichever of `SUMMARY_*`, `SMTP_URL` /
  `EMAIL_FROM` and `WEB_PUSH_*` that job is meant to use: rotating any of
  them reaches three resources. The app holds its own copy of
  `SUMMARY_API_KEY` and `SUMMARY_BASE_URL`, with `TRANSCRIBE_MODEL`, for
  voice-note transcription, which runs in the web app.
  Before deployment, verify that
  the job’s `DATABASE_URL` and the app’s database URL target the same
  database; update both when rotating it. The readiness probe verifies the
  local fixture in sample mode and validates the configured Overpass URL
  without contacting the provider. `SAFETY_FACILITIES_OVERPASS_URL`
  selects the deployed facility provider and is a non-secret environment
  variable. `AUTH_URL` is the other one: it names the app's public origin,
  and every custom write compares the request's `Origin` against it. Unset or
  mismatched, every custom write is refused with a `403` — deliberately, not
  by accident — and a custom domain in front of the app is reflected in it
  ([ADR-0025](../adr/0025-writes-prove-their-origin.md)). Push is off until the `WEB_PUSH_*` variables are set on both
  the app and the worker job, with the same production key pair
  ([ADR-0017](../adr/0017-web-push-notifications.md)): provisioning leaves
  them unset, and the runbook's push step sets them. Until then neither
  the immediate send nor the backstop runs. `WEB_PUSH_PRIVATE_KEY` is a
  secret. Set all three in one update: a partial set fails the readiness
  probe, so that revision never takes traffic. The probe cannot prove migrations ran against the app’s database;
  `.env.example` documents every variable; readiness and liveness probes
  point at /api/health.
- `PG_POOL_MAX=1` in production — a B1ms or shared Postgres has few connections to spare.
- The pool keeps an idle connection open for 2 minutes. That is longer than
  the map's 15-second poll, so a refresh reuses the open connection instead
  of paying a new TLS handshake (pg's 10-second default reconnected on every
  poll). It is shorter than the roughly 4 minutes after which Azure's outbound
  NAT drops an idle flow without telling either end. An idle connection the
  server or network closes is logged as `db-idle-connection-error`, and the
  next query opens a new one. An explicit `$disconnect()` closes the pool, so
  the one-shot worker execution and seed command exit instead of waiting for
  the idle timeout.

## Error states

| Failure | What happens |
|---|---|
| broken database connection settings detected by readiness | never ready; old revision keeps traffic; workflow red. GitHub OAuth credentials need separate sign-in verification; database reachability does not confirm sign-in works |
| migration fails | job execution fails; no revision created; old revision keeps serving; workflow red |
| a worker execution fails | that execution is Failed with its own logs; serving is untouched; the next tick runs five minutes later |
| one worker round throws (a summary provider down, say) | the rounds after it still run; the execution is Failed; the failed round's work waits for the next tick |
| the worker job doesn't exist | the deploy warns and continues; the web app ships; no city incidents are ingested, no resident report expires and no SOS email is sent |
| migration succeeds, revision never ready | old code serves the new schema (expand-only makes that safe); workflow red |
| image can't be pulled (GHCR package private) | revision never starts; old revision keeps traffic; workflow red |
| image build fails | workflow red; nothing deploys |
| app not in single-revision mode, no required HTTP readiness probe, or no migrate job | workflow refuses before building |
| a bad revision passed its probe and took traffic | [rollback-bad-deploy](../runbooks/rollback-bad-deploy.md) |

## Constraints & decisions

- GHCR, not ACR — free for public repos. The package is public so Container
  Apps can pull it without stored credentials. On first deployment, make
  the newly published package public **before the migration job runs**, or
  configure durable GHCR pull credentials on the migration job, the worker
  job **and** the Container App. A first attempt that publishes a private package
  can fail at Migrate; make it public before retrying.
  `docker/build-push-action` builds and pushes the image, then
  `azure/container-apps-deploy-action` deploys that image after migration.
  The separate `docker/login-action` authenticates the build runner to
  GHCR; the deploy action receives no registry credentials, so it does not
  store the short-lived `GITHUB_TOKEN` on the app.
- Container Apps consumption, min replicas 1, max replicas 1: one web
  replica always runs, so no visitor waits on a cold start of roughly 30
  seconds. See [ADR-0021](../adr/0021-web-app-always-on.md). The jobs
  still scale to zero between executions.
- The workflow's multi-line steps live in `.github/scripts/` (`preflight.sh`,
  `migrate.sh`, `wait-ready.sh`), runnable by hand after `az login` with the same env vars.
  `provision-production.sh` there creates the Azure resources the workflow
  expects; it is run by a person once, never by the workflow.
- Azure access from Actions is OIDC (federated credential on `main`), never
  a stored password.
- Migrations are expand-only: add tables, columns, and indexes; never drop
  or rename in the same deploy that stops using them. While a new revision
  waits to become ready, and after any rollback, the *old* code runs against
  the *new* schema. Additions and constraints must preserve old-revision
  reads and writes throughout deployment and rollback: for example, do not
  add a NOT NULL column without a default when old code may insert rows.
- The Azure migrator acquires a PostgreSQL session advisory lock before
  reading pending migrations and holds it through applying them. Closing
  its dedicated database connection releases the lock on success or
  failure; cancellation or timeout of the GitHub waiter does not release
  a lock held by a still-running Azure execution.
- The platform gates traffic, not the workflow; rollback is redeploying the
  previous image, not moving traffic. See ADR-0013.
- The worker is a scheduled job running the same image with a different
  command, not a second always-on replica and not the Functions timer this
  spec used to foreshadow. See
  [ADR-0018](../adr/0018-worker-on-a-schedule.md).
- Standing up production from nothing is
  [provision-production](../runbooks/provision-production.md).

## Verify

- The broken-revision drill, run on purpose periodically: deploy a revision with a bad `DATABASE_URL`, watch the old
  revision keep serving, and watch the workflow go red.
- A one-line PR reaches the live URL in < 10 minutes, untouched by hands.
- `curl https://<app>/api/health` says `db: "ok"`,
  `safetyFacilities.status: "configured"` and `geocoder.status: "configured"`.
- `az containerapp show -n <app> -g <rg> --query properties.template.scale`
  shows `minReplicas: 1`, and after an hour with no visitors the first page
  loads in under a second.
- `az containerapp job execution list -n <app>-worker -g <rg>` shows recent
  executions `Succeeded`, and the feed holds incidents a city source wrote,
  not only self-reported ones.
- On the live URL, a resident report filed more than 2 hours ago that
  nobody confirmed reads Expired within one more tick.
- `pnpm vitest run tests/unit/worker-once.test.ts`: the rounds run in
  order, a round that throws doesn't stop the ones after it, and the run
  reports failure when any round threw.

## Key ADRs

- [ADR-0013](../adr/0013-readiness-probe-gates-traffic.md) — the readiness
  probe, not the workflow, decides when a revision gets traffic.
- [ADR-0021](../adr/0021-web-app-always-on.md) — one web replica always
  runs, so no visitor meets a cold start.
- [ADR-0022](../adr/0022-report-push-from-the-web-app.md) — the web app
  pushes resident reports itself; the worker sweeps as a backstop.
- [ADR-0014](../adr/0014-migrate-in-a-container-apps-job.md) — migrations
  run in a Container Apps Job before each deploy.
- [ADR-0008](../adr/0008-azurite-seam.md) — the same code talks to local
  stand-ins or Azure by env var alone.
- [ADR-0012](../adr/0012-upstash-redis-cloud-dependency.md) — production
  uses its own Upstash database.


<!-- /coderabbit-ai-generated:v1 -->