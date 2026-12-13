# docs

Where to look, by question:

| Question | Where to look |
|---|---|
| "Why did we choose X?" | `docs/adr/`, one file per decision |
| "How does subsystem Y fit together?" | `docs/specs/`, one spec per subsystem or feature |
| "What went wrong before, and what did we learn?" | `docs/postmortems/`, the history of fixed bugs |
| "Something broke. What do I do?" | `docs/runbooks/`, step-by-step procedures |
| "What does this file do?" | The header comment at the top of the source file |

## Start here

Read [`specs/seams.md`](specs/seams.md) first. It describes the pattern the
rest of the project repeats: every external service has a local stand-in by
default, and the real service is used when an environment variable is set.

## The four kinds of document

- Specs describe current behavior in the present tense, and the PR that
  changes the behavior updates its spec. Issues and PRs link to specs; specs
  never mention issues. Each spec has a `type:` tag in its frontmatter:
  - `infrastructure` for contracts that cut across the app, such as seams,
    the monorepo layout, storage and deploy. They sit at the top of
    `docs/specs/` and start from `docs/specs/_template-infrastructure.md`.
  - `feature` for what a user can do. They live under
    `docs/specs/<domain>/<feature>.md` and start from
    `docs/specs/_template-feature.md`. Rename or move them within their domain
    folder when features merge or split.
- ADRs record one decision each and are never edited. A new ADR supersedes an
  old one.
- Postmortems tell the story of a fixed bug. They arrive with the fix PR, are
  never edited afterwards, and can cite issues, PRs and dates. See
  [`postmortems/README.md`](postmortems/README.md).
- Runbooks are the procedures a person follows when something breaks. The PR
  that changes a procedure updates its runbook, and drills check that it
  still works. See [`runbooks/README.md`](runbooks/README.md).

## The monorepo at a glance

```
apps/                           # deployable processes
├── web/                        #   Next.js app (the UI and API)
├── worker/                     #   background worker
├── db-server/                  #   dev-only Postgres host
└── migrate/                    #   migration CLI and seed script

packages/                       # shared libraries
├── db/                         #   Prisma schema + client + apply-migrations
├── services/                   #   external adapters (Azure, OpenStreetMap, push, email, AI)
├── domain/                     #   Zod schemas + queries (web-only)
├── redis/                      #   Upstash Redis (live locations, incident geo index)
├── nearby-push/                #   finds users near an incident and pushes to them
├── log/                        #   pino logger
└── auth/                       #   GitHub OAuth + database-backed sessions
```

Apps are deployable and packages are shared. No app imports from another app.
`@project` is a placeholder scope, meant to be replaced with search-and-replace.

To add a package, create `packages/<name>/`, add it to `pnpm-workspace.yaml`,
and add `"@project/<name>": "workspace:*"` to the dependencies of each app
that uses it. To add an app, create `apps/<name>/` and add it to
`pnpm-workspace.yaml`.

## Keeping the docs up to date

- New ADRs go in `docs/adr/`, in the format the `architecture-docs` skill
  (`.opencode/skill/architecture-docs/`) describes.
- A drill updates its runbook's "Last drilled" line.
- Two reviewer agents in `.opencode/agent/` cover the docs:
  `review-architecture` reviews `adr/`, `specs/`, `postmortems/` and
  `runbooks/`, and `review-docs` reviews READMEs and file headers but never
  specs or ADRs.
