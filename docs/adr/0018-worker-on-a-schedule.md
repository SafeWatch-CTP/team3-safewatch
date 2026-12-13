# ADR-0018: The worker runs as a scheduled Container Apps Job

## Status

Proposed

## Context

Production has never run the worker. Every merge ships the web app
([ADR-0013](0013-readiness-probe-gates-traffic.md),
[ADR-0014](0014-migrate-in-a-container-apps-job.md)) and nothing else, so the
live database holds only what people file through the app: no NYC 311 or NWS
ingestion, no AI summaries, no nearby-incident pushes. The feed and the map
are empty of city data and stay that way, however many keys are set.

`docs/specs/deploy.md` fixed two things that stand in the way. The posture is
consumption, min replicas 0, max replicas 1, and "anything needing always-on
gets its own discussion". And it said the worker would arrive "as a Functions
timer when precomputation arrives", an epic that has not started.

Two facts about the code decide the shape. `apps/worker/src/index.ts` cannot
run in Azure: its first act is `queueClient().createIfNotExists()`, which
defaults to the Azurite emulator on localhost, and production has no storage
account behind it. Meanwhile every loop is a thin wrapper over a function
that runs one round and returns (`runIngestRound()`, `runReportPushRound()`,
`runSummaryRound()`, `runExpiryRound()` and `runSosEmailRound()`), each
already covered by
integration tests, and none needs to run more often than every five minutes.

## Decision

A **Container Apps Job on a schedule** (`<app>-worker`, trigger `Schedule`,
`*/5 * * * *`, same environment, same image, command
`apps/worker/src/once.ts`) runs one round of each loop per execution and
exits.

1. `once.ts` awaits `runIngestRound()`, `runReportPushRound()`,
   `runSummaryRound()`, `runExpiryRound()` and `runSosEmailRound()` in that
   order, so the backstop for resident-report pushes
   ([ADR-0022](0022-report-push-from-the-web-app.md)) runs before the slow
   summary calls, a round
   summarizes what it just ingested, and a slow mail server delays nothing
   else. A round that throws is logged and the next one still runs, so a
   summary provider outage cannot stop reports from expiring. The process
   exits non-zero if any round threw, so a bad execution reads as Failed
   rather than Succeeded. It disconnects Prisma in a `finally`, because a
   held connection pool keeps the process alive until the replica timeout
   kills it.
2. The deploy workflow points the job at each new image, as it already does
   for the migrate job, but does not gate the deploy on it. A missing worker
   job is a warning: the web app has to stay deployable in a repo that has
   not provisioned one.
3. The job holds its own `database-url` and Upstash pair. `SUMMARY_*` and
   `WEB_PUSH_*` go on it when those features are wanted; unset, summaries
   fall back to the deterministic stand-in and pushes are skipped.
4. `index.ts` is unchanged and stays the entrypoint for `pnpm dev`.

**Runner-up: an always-on replica running `index.ts`.** One `min-replicas 1`
container app, no new entrypoint, and the module-level caches stay warm.
Rejected because it contradicts the scale-to-zero posture for a process that
sleeps between five-minute ticks, and its queue poll means provisioning a
storage account, all to save at most one tick of latency on the two jobs the
web app queues.

**Also considered: the Functions timer `deploy.md` foreshadowed.** A second
runtime, a second build pipeline and a second deployment story for two
function calls. It is the right answer if precomputation ever needs a fan-out
of many short tasks, and this ADR does not block it: it moves the schedule,
not the work.

**Also considered: a cron trigger inside the web app**, either a KEDA cron
scaler or a route a scheduler calls. Rejected because ingest would compete
with request serving on the single replica, scale-to-zero would make the
cadence unpredictable, and a route that ingests is a route someone can hit.

## Consequences

- **Easier**: city incidents populate without anyone touching anything, and
  the whole thing is one resource created by the provisioning script.
- **Easier**: a failed round is visible as a Failed execution with its own
  logs, the same debugging story as the migrate job.
- **Easier**: idle cost stays at zero, which is the posture the rest of the
  deploy already assumes.
- **Harder**: the NWS zone-geometry cache is module level, so an exiting
  process loses it and every execution refetches zone polygons from
  `api.weather.gov`. Throttling would show as `ingest round failed, will
  retry` for NWS alone, with 311 unaffected.
- **Harder**: a third resource holds a copy of `database-url` and the Upstash
  pair, so rotating either means updating the app, the migrate job and the
  worker job.
- **Accepted tradeoff**: a failed execution waits for the next tick rather
  than retrying immediately. `--replica-retry-limit 0` is deliberate: a round
  that fails on a lost database would fail again a second later, and
  retrying only stacks executions.
- **Accepted tradeoff**: the jobs the web app queues have no consumer in
  production. With `SMTP_URL` and `EMAIL_FROM` set, an SOS email still goes
  out, because the SOS email round sweeps unsent logs. Each execution sweeps
  at most 100, oldest first, so a backlog spreads across executions, and a
  log that waits past the 15-minute staleness cap is never sent.
  Resident-report pushes need no queue: the web app sends them itself, and
  the report-push round sweeps reports filed between 15 and 2 minutes ago
  as a backstop ([ADR-0022](0022-report-push-from-the-web-app.md)).
- **Accepted tradeoff**: nothing prunes the Redis geo index when a 311 row is
  closed, because `resolveMissing` runs for NWS only. That predates this
  decision and `public-feed-ingestion.md` still owns it.
- **Unverified**: cold-start time for a scheduled execution in the
  consumption environment, and whether a five-minute cadence with no warm
  zone cache draws throttling from the NWS. One local round takes about 40
  seconds end to end.

## See also

- `docs/specs/deploy.md` — the deploy contract this changes.
- `docs/specs/incidents/public-feed-ingestion.md` — what the rounds do.
- [ADR-0014](0014-migrate-in-a-container-apps-job.md) — the same image with a
  different command, which this reuses.
- `docs/runbooks/provision-production.md` — creates the job.
