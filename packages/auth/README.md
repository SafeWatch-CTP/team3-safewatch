# @project/auth

GitHub sign-in and the current user for the web app. Auth.js keeps sessions in
the database through the Prisma adapter.

## Public API

There are two entry points, kept apart on purpose.

`@project/auth` (`src/index.ts`) is what route code imports to find out who is
asking. It never imports `next-auth`, so it loads without `AUTH_SECRET` or a
request context:

| Export | What it does |
|---|---|
| `currentUserId()` | Returns the session user's id, or throws `AuthenticationRequiredError` |
| `AuthenticationRequiredError` | Marks an unauthenticated request, so the route can map it to the error shape |
| `getVerifiedGitHubEmail(accessToken)` | Gets the user's verified primary email from GitHub, for safe account matching |

`@project/auth/auth` (`src/auth.ts`) is the Auth.js instance:

| Export | What it does |
|---|---|
| `handlers` | The GET and POST route handlers, mounted at `/api/auth/[...nextauth]` |
| `auth()` | Reads the current session from the request's cookie |
| `signIn()` / `signOut()` | Starts GitHub authorization; ends the session and deletes its row |
| `authConfig` | The configuration object, so tests can check it without starting Auth.js |

`index.ts` must not re-export `./auth`. A static re-export would load
`next-auth` into every module that imports `@project/auth`, which would undo
the dynamic import in `current-user.ts`. See `docs/specs/auth.md`.

It depends on `next`, `next-auth`, `@auth/prisma-adapter` and `@project/db`.
Only `apps/web` uses it.

## Configuration

Set `GITHUB_ID`, `GITHUB_SECRET` and `AUTH_SECRET`. Local development also
sets `AUTH_TRUST_HOST=true`. The local GitHub OAuth app's callback URL is
`http://localhost:3000/api/auth/callback/github`; production has its own
OAuth app with the live URL.
