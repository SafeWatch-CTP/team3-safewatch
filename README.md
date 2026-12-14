# SafeWatch

A live safety map for New York City residents. It shows police, fire, 311
and weather incidents near you as they're reported, so you can avoid them.

**Live:** <https://safewatch.icysand-4ab7687b.canadacentral.azurecontainerapps.io/>
(sign in with GitHub; the first load after a quiet spell can take up to a
minute while the server wakes up)

## What it does

- **Incident map.** The home screen is a full-screen street map of active
  incidents. Each pin shows what happened and how serious it is
  ([spec](docs/specs/incidents/incident-map.md),
  [pins](docs/specs/incidents/incident-pin.md)).
- **Nearby emergency services.** Police stations, fire stations and
  emergency departments can be shown on the map
  ([spec](docs/specs/location/nearby-emergency-services.md)).
- **Your location.** Set it from your device or by typing an address. The
  map pins it and centers on it
  ([spec](docs/specs/location/user-location.md),
  [map pin](docs/specs/location/location-on-map.md)).
- **Incident feed.** Recent incidents newest first, filterable by category.
  Each one opens a detail page showing how far away it is
  ([feed](docs/specs/incidents/incident-feed.md),
  [detail](docs/specs/incidents/nearby-and-detail.md),
  [distance](docs/specs/location/distance-to-incident.md)).
- **AI summaries.** Each incident gets a one-sentence plain-language summary
  ([spec](docs/specs/incidents/ai-incident-summary.md)).
- **Report an incident.** Signed-in users can file a report, optionally by
  holding a button to record a voice note that becomes editable text
  ([report](docs/specs/incidents/self-report.md),
  [voice](docs/specs/incidents/voice-report.md),
  [transcription](docs/specs/incidents/voice-transcription.md)). Reports
  carry a "Community report" label on the feed, the map and the detail page,
  so they're never mistaken for city data
  ([label](docs/specs/incidents/community-report-label.md)).
- **Still there / Not there.** On a resident's report, anyone within half a
  mile (checked against their device's location) can answer **Still there**
  or **Not there** from the detail page. Three "Not there" answers since the
  last "Still there" close the report, and the person who filed it can close
  it themselves from anywhere. Incidents auto-close after 2 hours after the 
  last **Still there**.
  ([spec](docs/specs/incidents/still-there.md)).
- **Nearby-incident push notifications.** Turn them on and you get a push
  when a new incident is reported within 1 mile of your saved location,
  including a resident's report ("Community report · Downed tree
  approximately 1,600 ft. north of your location"). Past alerts are listed on the Alerts tab
  ([push](docs/specs/alerts/nearby-incident-push.md),
  [alerts](docs/specs/alerts/alert-feed.md)).
- **SOS and emergency contacts.** The SOS button calls 911 (EMS, police,
  fire) or opens your saved emergency contacts
  ([contacts](docs/specs/contacts/emergency-contact-form.md)).
- **Automatic incident ingestion.** The background worker pulls New York
  weather alerts and NYC 311 reports every 5 minutes
  ([spec](docs/specs/incidents/public-feed-ingestion.md)).

It works on phones, tablets and desktops. Phones get a bottom nav bar;
wider screens get a side rail
([page shell](docs/specs/design-system.md#the-page-shell)).

**Not built yet:** texting your emergency contacts from SOS. The API
records one SMS alert per contact
([spec](docs/specs/alerts/trigger-sos.md)), but nothing sends them yet and
the SOS button doesn't call it.

## Run it locally

No Docker and no cloud account needed. Everything installs from npm.

```bash
pnpm install
pnpm prisma:generate     # typed DB client
pnpm dev                 # web + worker + your own Postgres + Azurite
pnpm db:seed             # demo data (run while dev is running)
```

Check it worked: `http://localhost:3000/api/health` should return

```json
{"status":"ok","db":"ok","safetyFacilities":{"source":"sample","status":"ok"},"geocoder":{"source":"sample","status":"ok"},"push":{"source":"off","status":"ok"}}
```

Signing in needs a GitHub OAuth app (`AUTH_SECRET`, `GITHUB_ID`,
`GITHUB_SECRET`). Saving locations needs Upstash Redis
(`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`). Push needs a VAPID
key pair (`WEB_PUSH_*`; `.env.example` shows how to make one). Copy what you
need from [`.env.example`](.env.example) into a `.env` at the repo root, not
`apps/web/.env.local`: the worker reads only the root file, so a variable
kept in `apps/web/.env.local` reaches the web app but not the worker. Restart
`pnpm dev` after changing it. Facilities, geocoding, push, AI summaries and
voice transcription fall back to local stand-ins when their variables are
unset.

Before pushing, run `pnpm test && pnpm typecheck && pnpm build`. All
commands are in `package.json`.

## How it's built

A pnpm/Turborepo monorepo in TypeScript:

- **Web app:** Next.js with Leaflet maps. Pushes a resident's report to
  nearby users the moment it is filed.
- **Worker:** ingests the public feeds, writes AI summaries, pushes new city
  incidents to nearby users and expires resident reports nobody has
  confirmed.
- **Data:** Postgres via Prisma holds users, incidents, alerts and contacts.
  Upstash Redis keeps the geo index used for "near me" lookups.

Locally, Postgres and Azure Storage run as npm-installed stand-ins. In
production, the app runs on Azure Container Apps against a managed Azure
Postgres, and the same code just reads a different `DATABASE_URL`. One web
replica always runs, so nobody waits on a cold start, and the worker is a job
that starts every 5 minutes, does one round of each task and exits
([deploy](docs/specs/deploy.md)).

The docs are organized by the question you're asking:

- [`docs/specs/`](docs/specs/): how each feature behaves.
- [`docs/adr/`](docs/adr/): decisions and why they were made.
- [`docs/postmortems/`](docs/postmortems/): bug history.
- [`docs/runbooks/`](docs/runbooks/): operational procedures.

Start at [`docs/README.md`](docs/README.md).

## Team

- Alexander Chalif — [@achalif](https://github.com/achalif)
- Zihao Chen — [@Lenfried](https://github.com/Lenfried) - Map, device location, push notifications, Waze-style reporting, workers and expiry, Azure infrastructure, accessibility & UX
- Yewon Cho — [@yewon041](https://github.com/yewon041)
- Xiomara Estevez — [@XiomaraCs](https://github.com/XiomaraCs)

## Contributing

Workflow, ground rules and the documentation system are in
[`CONTRIBUTING.md`](CONTRIBUTING.md). Conventions for coding agents are in
[`AGENTS.md`](AGENTS.md).

---

<sub>Built on the CTP C12 full-stack starter: Next.js · Prisma · Postgres · Azure.</sub>
