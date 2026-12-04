# An undeclared dependency killed the dev server, and the worker ran with no credentials

**Filed:** no issue · **Fixed:** PR #44 · **Spec:** `docs/specs/observability.md`,
`docs/adr/0012-upstash-redis-cloud-dependency.md`

## Report

Two symptoms, reported together, that turned out to share nothing but a
terminal:

```
[turbo] @project/worker:dev: [Upstash Redis] Redis client was initialized
  without url or token. Failed to execute command.
[turbo] @project/worker:dev: {"level":40,"err":"TypeError: Failed to parse URL
  from /pipeline","msg":"incident saved but coordinate indexing failed"}
```

repeating every four seconds, and:

```
curl http://localhost:3000/
# 000 — connection refused
```

Smallest reproduction: `pnpm dev`, then `curl localhost:3000`. The web
process never reached "Ready". It printed its two "Compiled instrumentation"
lines and then:

```
Error: An error occurred while loading instrumentation hook: Failed to load
  external module @microsoft/opentelemetry: Error [ERR_MODULE_NOT_FOUND]:
  Cannot find package '@azure/logger' imported from
  .../@azure/monitor-opentelemetry-exporter/dist/esm/generated/logger.js
```

after which it exited, leaving nothing listening on port 3000 while turbo,
the worker, Azurite and Postgres all kept running.

## Expected vs actual

`AGENTS.md` promises the repo "runs locally with no Docker and no cloud
account", and `pnpm dev` is the single command that makes that true.

Expected: `pnpm dev` serves the app and runs the worker.
Actual: the web process died during boot, and the worker ran to completion
while silently failing every Redis write.

No spec covers what `pnpm dev` guarantees, and no spec says what the app does
when telemetry is *not* configured. `observability.md` describes the behavior
when App Insights is wired up and is silent on the unconfigured case, which is
the case every developer is in. That absence is part of the root cause below.

## Root cause

Three independent causes, none of which produced an error naming its own
mechanism.

**1. The web server died because of a dependency nobody imported.**

`apps/web/instrumentation.node.ts` opened with a static
`import { useMicrosoftOpenTelemetry } from "@microsoft/opentelemetry"`.
That package pulls in `@azure/monitor-opentelemetry-exporter@1.0.0-beta.47`,
whose `dist/esm/generated/logger.js` imports `@azure/logger` without listing
it in its own `dependencies`. pnpm links only declared dependencies, so the
import threw `ERR_MODULE_NOT_FOUND`, Next.js treats a failing instrumentation
hook as fatal, and the process exited.

The file already guarded its work behind `APPLICATIONINSIGHTS_CONNECTION_STRING`
and `TELEMETRY_TO_CONSOLE`, and with neither set it would have done nothing at
all. It never reached the guard. **A static import runs when the module loads,
whether or not its binding is ever referenced**, so the decision not to use
telemetry was made two statements too late.

The undeclared dependency is an upstream packaging bug in a beta release. npm's
flat `node_modules` would have resolved it by accident from the hoisted root.
pnpm's strict layout is what turned a latent bug into a crash, which is the
tradeoff that layout exists to make.

**2. The worker never read the repo-root `.env`.**

The Upstash credentials live in the root `.env`. `apps/web/next.config.ts`
loads that file explicitly with `process.loadEnvFile`, because Next reads env
files only from `apps/web`. The worker's `tsx watch src/index.ts` had no
equivalent, so `Redis.fromEnv()` in `packages/redis/src/client.ts` found
nothing.

`@upstash/redis` 1.39 made this hard to read. `fromEnv()` does not throw on
missing variables; it `console.warn`s and returns a client with
`url: undefined`. The real failure surfaced one layer later as
`TypeError: Failed to parse URL from /pipeline`, a relative path with no base,
logged by the `catch` in `upsertIncident` as "incident saved but coordinate
indexing failed". Nothing in that message points at configuration.

The obvious fix is also wrong: a `process.loadEnvFile()` call at the top of
`apps/worker/src/index.ts` runs too late. ESM evaluates every static import
before the importing module's body, and the chain
`index.ts → ingest/run → incidents → @project/redis` means `Redis.fromEnv()`
has already read an empty environment by then.

## The fix

Declare the missing dependency through `packageExtensions` in
`pnpm-workspace.yaml`, where this repo already keeps `overrides` and
`allowBuilds`, so `@azure/logger` resolves for the exporter that needs it.
Separately, move both telemetry imports in `instrumentation.node.ts` to
`await import()` inside the branch that uses them, so an exporter that is not
in use cannot fail the hook regardless of how its own dependencies are
declared. Removing both static imports left the file with no imports or
exports, which makes TypeScript treat it as a script and reject top-level
`await`, so an explicit `export {}` keeps it a module.

For the worker, load the root `.env` with tsx's `--env-file-if-exists` flag in
the `dev` script. A CLI flag runs before any module is evaluated, which is the
only point early enough. The `-if-exists` variant keeps a fresh clone with no
`.env` from failing to start, matching the `try {} catch {}` that
`next.config.ts` already uses on the same file.

The deleted database was replaced with a new one and the credentials
re-pasted, with straight quotes.

## Why our defenses missed it

`pnpm test`, `pnpm typecheck`, and `pnpm build` all pass with causes 1 and 2
present. AGENTS.md names those three as the gate before declaring work done,
and none of them starts either process.

Tests never load the instrumentation hook, so the crash is invisible to them.
Tests also never reach Upstash by design: ADR-0012 commits to replacing
`@project/redis` with an in-memory fake precisely so `pnpm test` needs no
account. That decision is correct and it is also why a worker with no
credentials passes the suite.

`pnpm build` passed because the failure is at runtime module resolution, not
compilation. The typecheck passed for the same reason.

What is missing is any check that `pnpm dev` actually serves a request.
`observability.md`'s Verify section asks for a trace walkthrough on demand; it
does not ask that the server start. The smallest honest defense here,
`curl localhost:3000` plus one clean worker ingest round, would have caught two
of the three causes in seconds.

Cause 3 is not a defense failure. ADR-0012 wrote it down in advance as an
accepted consequence, and then it happened.

## What changed beyond the fix

- Nothing tests any of this, and this postmortem does not add such a test. A
  smoke check that `pnpm dev` answers `GET /` and that the worker logs one
  ingest round with no Upstash warnings is worth its own issue.
- No spec changed. `observability.md` still describes only the configured
  case. Stating what the app does when telemetry is off, namely nothing, and
  that an unconfigured exporter must never be loaded, belongs in that spec and
  is left for the issue above.
- ADR-0012's "Revisit when" condition has now been met once. That is recorded
  here rather than in the ADR, which is write-once.
