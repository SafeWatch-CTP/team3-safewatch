# @project/web

The Next.js app people use in the browser: GitHub sign-in, the incident map
and feed, alerts, emergency contacts and SOS, plus the API routes behind them.
Pages render on the server; forms and anything interactive are Client
Components.

## Where things are

- `app/` has the pages: the home map (`page.tsx`), `incident_feed/`,
  `alerts/`, `contacts/` and `signup/`. Components shared between pages are in
  `app/_components/`.
- `components/` has the shell pieces: the bottom nav, bottom sheet, SOS button
  and icon.
- `app/api/v1/` is the JSON API: alerts, contacts, geocode, incidents,
  location, push, safety facilities and transcription. Every route there
  needs a session.

These routes work without signing in:

| Route | Method | Purpose |
|---|---|---|
| `/` | GET | Landing page and GitHub sign-in |
| `/api/auth/*` | GET/POST | Auth.js OAuth and session endpoints |
| `/api/health` | GET | Health check: the process, the database and each external service |

## Dependencies

- `@project/db` for the Prisma client and generated types
- `@project/domain` for Zod schemas and database queries (only web uses it)
- `@project/services` for the queue, storage, push, email, AI and map data adapters
- `@project/auth` for GitHub OAuth and the current user
- `@project/redis` for live locations and the incident geo index
- `@project/nearby-push` to push a resident's report to people nearby
- `@project/log` for logging

Nothing else imports this app.

## Running it

```bash
pnpm dev:web     # the Next.js dev server only, with Turbopack
```

It needs Postgres and Azurite running too, so you'll usually start
everything at once with `pnpm dev` from the repo root.
