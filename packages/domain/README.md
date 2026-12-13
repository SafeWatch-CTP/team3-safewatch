# @project/domain

The Zod schemas that validate requests, and the database queries the web app
runs. Only `apps/web` imports this package (ADR 0009).

Everything is exported from `src/index.ts`. The code is split by model:

- `src/zod_schemas/` has one file of schemas and their inferred types per
  area: users, incidents, contacts, alerts, location, push and transcription.
- `src/queries/` has the matching Prisma queries, plus `incident-marks.ts`
  for the "Still there" answers.
- `src/geo.ts` has the straight-line distance formula, shared by the browser and the server.

It depends on `@project/db` for the client and on `zod`.

## Why only the web app uses it

The worker gets its data from public feeds, queue messages and its own
database reads, and writes with Prisma directly. Input from users always
arrives through the web app, which has already validated it, so the worker
has no use for these schemas or queries. Keeping them in a package the worker
doesn't depend on makes that boundary explicit: the worker can't import
`@project/domain`.
