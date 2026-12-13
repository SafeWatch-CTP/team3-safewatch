# ADR-0021: The web app keeps one replica running

## Status

Proposed

## Context

`docs/specs/deploy.md` set the web app to consumption, min replicas 0, max
replicas 1, and said "anything needing always-on gets its own discussion".
Scale-to-zero means that after a few idle minutes no replica runs, and the
next visitor waits for one to start.

That wait was measured on a cold start of the production app. Pulling the
424 MB image took 19.3 s; creating and starting the container took about
2 s more; Next.js then has to start and pass the readiness probe on
`/api/health`. The first page after idle takes roughly 25–30 s. A warm
replica answers the same page in about 0.16 s.

SafeWatch is checked when someone wants to know whether a place is safe
right now. Half a minute of blank page is long enough for them to give up,
and it looks broken in a demo. Most of the wait is the image pull, which no
change to application code shortens.

## Decision

The web app runs with **min replicas 1**, max replicas 1. One replica is
always running, so no visitor waits on a cold start.

1. The setting lives on the Container App (`--min-replicas 1`). The deploy
   workflow never sets scale, so each deploy keeps it. The provisioning
   script and runbook create the app with it.
2. The worker and migrate jobs are unchanged. They are scheduled and manual
   jobs, they scale to zero between executions, and nothing waits on their
   start time ([ADR-0018](0018-worker-on-a-schedule.md)).
3. Max replicas stays 1. This decision is about start-up latency, not
   capacity.

**Runner-up: stay at zero and warm the app by hand before a demo.** Free,
and it works for a planned presentation. Rejected because any other visitor
still meets the cold start, and the app is meant to be usable when nobody
planned to open it.

**Also considered: shrink the image.** It shortens every start and is still
worth doing, but a smaller image still leaves a cold start of several
seconds, and it is a larger change to the build. It doesn't conflict with
this decision.

**Also considered: raise min replicas only around demos.** The same two
commands each time, and someone has to remember both. Rejected as the
default. It is still the way back if the cost below proves too high.

## Consequences

- **Easier**: every visit, first or not, gets a warm replica.
- **Easier**: the readiness probe always has a replica to check, which
  answers the open question in [ADR-0013](0013-readiness-probe-gates-traffic.md)
  about probes and scale-to-zero for the steady state.
- **Harder**: the app costs money when idle. 0.5 vCPU and 1 GiB held all
  month is billed at Container Apps' idle rate after the monthly free
  grant, which the worker job also draws on. Estimated at around $10 a
  month idle, more when busy. This estimate is not checked against an
  invoice.
- **Harder**: the replica holds its database connection (`PG_POOL_MAX=1`)
  all the time, and the probes run `SELECT 1` every 10 and 30 seconds,
  around the clock. Postgres is always on already, so this adds load but no
  new resource.
- **Accepted tradeoff**: the broken-revision drill no longer starts from
  scale-to-zero, because production is never at zero. Setting min replicas
  to 0 for the drill and back afterwards is still possible.
- **Unverified**: the cost estimate, and whether Container Apps ever
  restarts the one replica (for platform maintenance, say). A restart would
  bring back a single cold start.

## See also

- `docs/specs/deploy.md`: the deploy contract this changes.
- `docs/runbooks/provision-production.md`: creates the app with this
  setting.
- [ADR-0013](0013-readiness-probe-gates-traffic.md): the readiness probe.
