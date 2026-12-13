# @project/worker

The background process. Locally it's one long-running process with a loop per
task. In production, a scheduled Container Apps Job runs one round of each
task every 5 minutes through `src/once.ts`, then exits (ADR 0018).

| Task | Local interval | What it does |
|---|---|---|
| Ingest (`src/ingest/`) | 5 min | Turns NWS alerts, NYC 311 requests and MTA subway service alerts into incidents, and pushes new ones to nearby users |
| Report push (`src/report-push.ts`) | 1 min | Sends any resident-report push the web app missed |
| Summaries (`src/summaries.ts`) | 5 min | Writes AI summaries for incidents |
| Expiry (`src/expiry.ts`) | 5 min | Expires resident reports nobody confirmed |
| SOS email (`src/sos-email.ts`) | 1 min | Emails emergency contacts about a triggered SOS |

The local process also polls the `jobs` queue. It handles `sos.triggered`
messages, and logs and discards anything else.

It depends on `@project/db`, `@project/services`, `@project/redis`,
`@project/nearby-push` and `@project/log`. Nothing imports it.

## Running it

```bash
pnpm worker     # starts every loop and the queue poll
```

It needs Azurite (for the queue) and the database running. `pnpm dev` from
the repo root starts everything.

## Adding work

- For a queue message, add a `case` for its `msg.type` to `handle()` in
  `src/index.ts`.
- For a periodic task, start its loop in `src/index.ts` and add a round to
  `ONCE_ROUNDS` in `src/rounds.ts`. Without the round, production never runs
  it.
