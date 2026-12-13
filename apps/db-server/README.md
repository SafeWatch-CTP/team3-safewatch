# @project/db-server

Runs a real PostgreSQL server as a child process, for local development only.
Production doesn't run it: there, `DATABASE_URL` points at Azure Database for
PostgreSQL, and the same Prisma client in `@project/db` connects to it with no
code changes.

## What it does

- Starts Postgres from the `embedded-postgres` npm package, which ships the
  native binaries.
- Keeps its data in `.pgdata/` at the repo root.
- Applies any pending migrations on startup, using `applyMigrations` from
  `@project/db`.
- Listens on port 5433, or on `DB_PORT` if it's set.
- Shuts down cleanly on SIGINT and SIGTERM.

It depends on `@project/db` (for `applyMigrations`), `@project/log`,
`embedded-postgres` and the `pg` driver. Nothing imports it; it's a standalone
entry point.

## Running it

`pnpm dev` at the repo root starts it along with everything else. To run only
the database, in the foreground:

```bash
pnpm db:dev
```
