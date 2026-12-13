# Setting up SafeWatch on your machine

This gets you from a fresh clone to a local copy with sign-in, saved
locations and push notifications working. You don't need Docker or a cloud
account of your own. Postgres and the Azure storage emulator (Azurite) run
inside `pnpm dev`.

## 1. Install the tools

- Node 22.9 or newer. The worker starts with `--env-file-if-exists`, which
  older versions don't have. Node 24 works.
- pnpm 11. Run `corepack enable` once and Node picks the version pinned in
  `package.json`. Always use `pnpm`, never `npm`.
- Git, and `openssl` for one command below. Git Bash on Windows includes it.

## 2. Install and start

```bash
git clone https://github.com/SafeWatch-CTP/team3-safewatch.git
cd team3-safewatch
pnpm install
pnpm prisma:generate
pnpm dev
```

Then, in a second terminal while `pnpm dev` is running:

```bash
pnpm db:seed
```

Open http://localhost:3000/api/health. You should see `"db":"ok"`. At this
point the map, feed and demo data work, but you can't sign in yet.

## 3. Create the root `.env`

Make a file named `.env` in the repo folder, next to `package.json`. Put
every variable in this file. Don't use `apps/web/.env.local`: the web app
reads that file, but the worker doesn't, so anything you keep there never
reaches the worker. Git ignores `.env`, so your secrets stay on your
machine.

[`.env.example`](.env.example) lists every variable the app reads. You need
the ones below.

### Sign-in

```
AUTH_SECRET=
GITHUB_ID=
GITHUB_SECRET=
```

Make your own `AUTH_SECRET` with `openssl rand -base64 33`. Ask a teammate
for `GITHUB_ID` and `GITHUB_SECRET`. The team shares one GitHub OAuth app
for local development, with the callback URL
`http://localhost:3000/api/auth/callback/github`. GitHub is the only way to
sign in, and your GitHub account needs a verified email address.

### Saved locations (Upstash Redis)

```
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=
```

Ask a teammate for both values. Upstash has no local stand-in, so saving a
location, nearby search and push matching all need it. The whole team uses
the same database, so a teammate's saved location can match one of your
test reports. If a push arrives that you didn't expect, that's usually why.

### Push notifications

```
WEB_PUSH_PUBLIC_KEY=
WEB_PUSH_PRIVATE_KEY=
WEB_PUSH_SUBJECT=mailto:safewatch-dev@example.com
```

Make your own key pair:

```bash
pnpm --filter @project/services exec web-push generate-vapid-keys
```

Paste the public key and the private key into `.env`. Keep the private key
to yourself; nobody else needs it. The subject only has to be a `mailto:`
address or an `https://` URL, and users never see it. Set all three
variables or none of them. If you set only some, the app refuses to start
push and tells you which ones are missing.

Push is optional. Leave all three out and the rest of the app works, while
the Alerts page says push isn't set up.

### Everything else

Facilities, address lookup, AI summaries and voice transcription fall back
to local stand-ins when their variables are unset. Leave them out unless
you're working on one of those features.

## 4. Restart and check

Stop `pnpm dev` (Ctrl+C) and start it again. The app reads `.env` only when
it starts, so edits take effect after a restart.

Open http://localhost:3000/api/health again. With push keys set, it shows:

```json
"push":{"source":"web-push","status":"configured"}
```

`"source":"off"` means the push keys aren't being read: check that they're
in the root `.env` and that you restarted.

## 5. Try push with two users

You need two users signed in at the same time. With two GitHub accounts
(a teammate's, or a second one of your own), use two separate browser
profiles on your own computer, for example Chrome and Firefox, both on
`http://localhost:3000`.

With one GitHub account, sign in as the seeded demo user in an incognito
window instead. Sessions live in the database, so you can add one for it
on your **local** database only, never production:

```bash
pnpm db:seed
cd apps/migrate && pnpm exec tsx -e "
(async () => {
  const { prisma } = await import('@project/db');
  const token = require('node:crypto').randomBytes(32).toString('hex');
  await prisma.session.create({ data: { sessionToken: token, userId: 'demo-user', expires: new Date(Date.now() + 7 * 864e5) } });
  console.log(token);
  await prisma.\$disconnect();
})();"
```

In the incognito window, open DevTools → *Application* → *Cookies* →
`http://localhost:3000`, add a cookie named `authjs.session-token` with the
printed token and path `/`, and refresh. That window is browser A, the
reporter. Your normal window is browser B: Chrome turns push off in
incognito, so the receiver can't be the incognito one.

Phones won't work for this locally. Browsers only allow push on HTTPS or on
`localhost`, and a phone that opens your laptop's network address
(`http://192.168.x.x:3000`) gets neither, so it can't turn push on.

1. Sign in as a different GitHub user in each browser.
2. In both, open the Alerts page, turn on the **Push** switch and allow
   notifications.
3. In both, save a location on the home page, within a mile of each other.
4. In browser A, file a report. Within a few seconds, browser B gets a
   notification titled "Community report", such as "Downed tree
   approximately 1,600 ft. north of your location". Browser A gets
   nothing, because people aren't notified about their own reports.
5. Tap the notification in B. It opens the report, and the alert is listed
   on B's Alerts page.

The web app sends that push the moment the report is filed. The worker
also checks every minute for reports filed 2 to 15 minutes ago that never
reached someone; normally it finds nothing to send.

## Before you push code

```bash
pnpm test
pnpm typecheck
pnpm build
```

The tests run on an in-memory database and need no services, so `pnpm dev`
can be stopped or running.

Stop `pnpm dev` before running `pnpm build`. Both write to the same `.next`
folder, and a build that runs while dev is up leaves the dev server
returning 500 errors until you restart it.

## Troubleshooting

Every test fails with "Cannot read properties of undefined (reading
'config')". You're on Windows and the terminal's path starts with a
lowercase `c:\`. Open a terminal at `C:\...` (capital C) and run the tests
from there.

`pnpm prisma:generate` fails with `EPERM`. `pnpm dev` holds the Prisma
engine file open. Stop dev, run the command, then start dev again.

You saved a location but never get a push. Check, in order: the health
check shows push as `configured`; the Upstash values are in the root
`.env`, not only in `apps/web/.env.local`; both users turned push on; and
the two saved locations are within a mile of the report.

The database is in a bad state. Stop dev, run `pnpm db:reset`, start dev,
then run `pnpm db:seed` again. This deletes your local data.

## Rules for the `.env` file

Never commit `.env`, `.pgdata/` or `.azurite/`. Share secrets with
teammates in a direct message or a password manager, not in the repo, in
issues or in a group chat.
