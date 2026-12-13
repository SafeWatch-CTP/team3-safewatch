# @project/db

The Prisma schema, the generated client, the migrations, and the
`applyMigrations` helper. Every app and most packages import the client from
here.

## Public API

`@project/db` (`src/index.ts`) exports:

| Export | What it is |
|---|---|
| `prisma` | The PrismaClient, one per process. It's cached on a global so hot reloads reuse it. |
| `LOCAL_DEV_URL` | The local database URL, `postgresql://postgres:postgres@127.0.0.1:5433/postgres` |
| `PrismaClient`, the enums and the `Incident` type | Re-exported from the generated client |

The migration runner has its own entry point, so the web bundle never
includes it:

```
import { applyMigrations } from "@project/db/migrate";
```

## Which database the client connects to

| Database | When | How |
|---|---|---|
| PGlite | Tests (`PGLITE_DATA_DIR` set) | Postgres compiled to WebAssembly, in memory, no server |
| Local Postgres | Local dev (no env vars) | The server `apps/db-server/` runs on `127.0.0.1:5433` |
| Azure Postgres | Production (`DATABASE_URL` set) | Azure Database for PostgreSQL over the network |

## Dependencies

- `@project/log`, used by `applyMigrations`
- `@prisma/client`, the Prisma runtime, which `pglite-prisma-adapter` also
  needs as a peer dependency
- `@prisma/adapter-pg`, the driver adapter for the `pg` pool
- `@electric-sql/pglite` and `pglite-prisma-adapter`, for the test database
- `pg`, the PostgreSQL client driver

`apps/web`, `apps/worker` and `packages/domain` import `@project/db`.
`apps/db-server` and `apps/migrate` import `@project/db/migrate`.

## Generating the client

```bash
pnpm prisma:generate
```

The client is generated into `src/generated/prisma/`, as set by the `output`
field in `prisma/schema/schema.prisma`. That folder is gitignored, so run
the command after a fresh install and after every schema change.

## Adding a migration

The schema is split across the `.prisma` files in `prisma/schema/`, one per
area (users, incidents, alerts, contacts, push subscriptions).

1. Edit the right file in `prisma/schema/`.
2. From this directory, run `prisma migrate dev --create-only`.
3. Read the generated SQL in `prisma/schema/migrations/`.
4. Run `pnpm prisma:generate` to update the client types.

Migrations are append-only. Never edit or delete one that has been applied
anywhere; fix it with a new migration (see
`docs/postmortems/2026-11-17-deleted-migration-left-a-column-behind.md`).
