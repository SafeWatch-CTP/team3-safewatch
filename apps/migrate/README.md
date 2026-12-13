# @project/migrate

Two one-off scripts: one applies database migrations, the other loads demo
data.

| Script | Command | Purpose |
|---|---|---|
| `src/index.ts` | `pnpm db:migrate` | Apply pending migrations over the wire |
| `src/seed.ts` | `pnpm db:seed` | Seed the demo user and sample dispatch incidents |

Local development rarely needs `db:migrate`, because db-server applies
migrations when it starts. In production, the deploy workflow runs it in the
`safewatch-migrate` Container Apps Job before each new revision (ADR 0014).

Both scripts need the database running (`pnpm dev` or `pnpm db:dev`):

```bash
pnpm db:migrate      # apply pending migrations
pnpm db:seed         # seed demo data (safe to re-run)
```

It depends on `@project/db` (for `applyMigrations` and the client) and the
`pg` driver. Nothing imports it.

## The seed data

The seed upserts one user, `demo-user`, and loads the made-up dispatch calls in
`src/data/ny-dispatch-calls.csv` as incidents with timeline updates.
`src/dispatch-csv.ts` reads the CSV and maps each call's radio code to a
category and severity. Each call stores how many minutes ago it happened, not
a fixed time, so a fresh seed always looks current.

Re-running is safe. The seeded incidents are tagged `DEMO_CAD`, and a re-seed
replaces only those, so it never touches what the ingest worker saved. None
of this runs in production. To change the starting data, edit the CSV or
`src/seed.ts`.
