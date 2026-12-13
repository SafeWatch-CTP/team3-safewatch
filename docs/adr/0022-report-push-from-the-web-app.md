# ADR-0022: Resident-report pushes are sent from the web app, after the response

## Status

Proposed

## Context

A resident's report was pushed to nearby users through a queue job,
`incident.reported`, that the worker consumed. Locally that took seconds,
because `pnpm dev` runs a worker that polls Azurite all the time. Production
has neither a storage account nor an always-running worker: the worker is a
job that starts every 5 minutes ([ADR-0018](0018-worker-on-a-schedule.md)).
A sweep of recent reports in each execution would have worked, with up to
about 5 minutes of delay.

Push is the feature people watch for in a demo: one phone files a report,
another buzzes. Minutes of silence reads as broken. Apps that push instantly
have a process that is already awake when the event happens. When a report
is filed, the web app's process is awake, already holds the report, and has
everything delivery needs: the database, Upstash, and the VAPID keys it
already reads to show the subscribe control.

The matcher lived in `apps/worker`, and no app imports another
([monorepo](../specs/monorepo.md)). `packages/services` holds adapters to
outside services and depends on neither the database nor Redis, and
`packages/domain` is web-only ([ADR-0009](0009-domain-web-only.md)).

## Decision

1. **The web app sends a resident report's pushes itself.** After
   `POST /api/v1/incidents` has sent its `201`, the route runs the matcher
   for that report with Next.js `after()`, in the same process. The
   reporter's response never waits on it, and a failure in it is logged and
   changes nothing for the reporter.
2. **The matcher moves to a new package, `packages/nearby-push`**, depending
   on `db`, `redis`, `services` and `log`. The web app and the worker import
   it. Ingested incidents are still matched by the worker, in its ingest
   round.
3. **The worker keeps a backstop sweep** of resident reports filed between
   15 and 2 minutes ago, every 60 seconds in `pnpm dev` and once per
   scheduled execution in production. It re-reads each report when its turn
   comes and checks its age then. It catches a report whose immediate
   send never ran or never finished. The 2-minute start keeps it from
   running at the same moment as the immediate send, because the per-user
   duplicate check reads before it writes.
4. **The `incident.reported` queue job goes away.** The web app queues
   nothing for a report, and the dev worker no longer handles that type.

**Runner-up: the sweep alone.** One code path, no new package, no change to
who sends. Rejected for the delay: 2 to 3 minutes on average, up to about
6, in the one place the delay shows.

**Also considered: a queue with a consumer that starts on demand** (a
Container Apps Job with an Azure Queue trigger). Event-driven and idle at
zero, but a cold start is about 25 to 30 seconds, most of it pulling the
424 MB image, and it needs a storage account the deploy doesn't have.

**Also considered: an always-running worker polling the queue.** Instant,
and the shape `pnpm dev` already has. Rejected for the same reasons
ADR-0018 gave: a second always-on process and a storage account, for one
job type.

## Consequences

- **Easier**: a resident report pushes within seconds in production, the
  same as locally, and the demo shows it.
- **Easier**: one path everywhere. `pnpm dev` and production send the same
  way, and the production log no longer records a failed queue call after
  every report.
- **Easier**: the matcher has one home that both processes use, instead of
  living inside an app.
- **Harder**: two processes send pushes. Ingested incidents push from the
  worker and resident reports from the web app, so a push problem can be in
  either process's logs. They share the package, the keys and the records.
- **Harder**: the app's private VAPID key is now used for signing, not only
  held next to the public one. Both resources already hold the same pair.
- **Harder**: the immediate send shares the web app's one database
  connection (`PG_POOL_MAX=1`). At this app's scale that costs milliseconds;
  at a large scale, sending belongs back in a worker behind a real queue.
- **Accepted tradeoff**: work running in `after()` dies with its replica. A
  deploy or platform restart mid-send loses that send, and the sweep
  delivers it 2 to about 7 minutes late to every user it hadn't recorded
  yet. A user whose `PENDING` alert was written before the replica stopped
  is not retried, the same record-first rule ingest follows.
- **Accepted tradeoff**: the 2-minute grace narrows the race between the
  two paths without closing it. More than about 100 nearby users with slow
  push services could keep an immediate send running past 2 minutes, and a
  user could then get two alerts. A unique claim per report and user would
  close it, at the cost of a schema change.
- **Unverified**: how long a revision swap lets in-flight `after()` work
  run before the old replica stops.

## See also

- `docs/specs/alerts/nearby-incident-push.md`: the behavior.
- [ADR-0017](0017-web-push-notifications.md): Web Push itself. Its
  "send from the worker" now holds for ingested incidents only.
- [ADR-0018](0018-worker-on-a-schedule.md): the scheduled worker that runs
  the backstop.
- [ADR-0021](0021-web-app-always-on.md): the always-on web app. Not
  required for this: the report's own request wakes a replica.
