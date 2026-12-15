---
type: feature
---
# A subscribed user gets a push when a new incident is reported near them

## Why
The incident feed and map only help a user who is looking at them. A user
who has saved a location wants to hear about a new incident near it while
the app is closed: one notification that says what happened, how serious it
is and how far away, and opens the incident when tapped.

## Where it lives
- `apps/web/app/alerts/push-toggle.tsx`: the on/off switch beside the `/alerts` title
- `apps/web/app/alerts/push-subscription.ts`: the browser side (permission,
  service worker, subscribe, unsubscribe, resync) and its two requests
- `apps/web/app/manifest.ts`: the web app manifest, so iPhone and iPad can
  add SafeWatch to the Home Screen as an app, where push is allowed
- `apps/web/app/app-icon/[size]/route.ts` and `apps/web/app/apple-icon.ts`:
  the app icons the manifest and the Home Screen use, drawn at request time
  (`app-icon/art.ts`)
- `apps/web/public/sw.js`: the service worker that shows a push and opens
  its incident on tap
- `apps/web/app/api/v1/push/subscription/route.ts`: `PUT` and `DELETE`
- `packages/domain/src/zod_schemas/push.ts`: `pushSubscriptionSchema`,
  `pushUnsubscribeSchema`
- `packages/domain/src/queries/push.ts`: `savePushSubscription`,
  `removePushSubscription`
- `packages/db/prisma/schema/pushSubscription.prisma`: the `PushSubscription`
  model, one row per subscribed browser
- `packages/services/src/web-push.ts`: the Web Push seam (VAPID config,
  `sendWebPush`, `webPushHealth`). See [ADR-0017](../../adr/0017-web-push-notifications.md)
- `packages/redis/src/geo.ts`: `getUserLocations`, saved locations for many
  users in one call
- `packages/nearby-push/`: matching, wording and delivery, shared by the web
  app and the worker because no app imports another
  ([monorepo](../monorepo.md)). `notifyNearbyUsers` matches and delivers;
  `notifyAboutReport` re-reads one resident report and passes it on with the
  reporter excluded; `runReportPushRound` is the backstop sweep. See
  [ADR-0022](../../adr/0022-report-push-from-the-web-app.md)
- `apps/worker/src/ingest/run.ts`: passes each round's newly created
  incidents to `notifyNearbyUsers`
- `apps/web/app/api/v1/incidents/route.ts`: once the `201` is sent, runs
  `notifyAboutReport` for the new report with Next.js `after()`
- `apps/worker/src/rounds.ts`: runs the sweep once per scheduled execution
  (production); `apps/worker/src/index.ts` runs it every 60 seconds
  (`pnpm dev`)

## Behavior
- **Turning push on.** On `/alerts`, a signed-in user turns on the **Push**
  switch beside the title (named "Push notifications" for screen readers).
  The browser asks for notification permission. When it is granted, the page
  registers `/sw.js`, subscribes with the server's VAPID public key and sends
  the subscription to `PUT /api/v1/push/subscription`. The switch then
  reads on.
- **Denying permission.** If permission is denied, the control says
  notifications are blocked for this site and how to allow them. If the
  prompt is dismissed, the control stays off. Nothing else in the app
  changes.
- **Turning push off.** Turning the switch off sends `DELETE /api/v1/push/subscription`
  and then unsubscribes the browser. If the request fails, the control stays
  on and shows the error. A `404` (the server doesn't hold this browser for
  this user) counts as already off.
- Until the browser has said whether push is possible, the switch is
  natively disabled and cannot take focus, because the answer may replace
  it with a message.
- While a request is in flight the switch stays focusable and ignores
  presses (`aria-disabled`). When a press leaves the switch replaced by a
  message (blocked, unsupported, not set up), focus moves to that message.
- **When the control is unavailable.** A browser without service workers or
  the Push API is told it can't receive push notifications. On an iPhone or
  iPad, where Safari offers push only to an app on the Home Screen, it is
  told how to get there instead: tap Share, then Add to Home Screen, and open
  SafeWatch from there. When the server
  has no VAPID keys, the control says push isn't set up on this server, and
  no subscription is possible. In these cases, and when permission is
  denied, the switch is hidden and the message shows under the title.
- **Resync.** When `/alerts` loads in a browser that already has permission
  and a subscription, it sends that subscription again with `PUT`. That
  refreshes the keys and makes the signed-in user its owner. A subscription
  made with a different VAPID public key is unsubscribed, and the control
  reads off.
- **`PUT /api/v1/push/subscription`** takes
  `{ endpoint, keys: { p256dh, auth } }` and answers `200 { endpoint }`.
  - The user comes from the session, never from the body.
  - The endpoint must be an `https` URL of at most 2048 characters, on a
    known browser push service, on the standard port: `fcm.googleapis.com`,
    `updates.push.services.mozilla.com`, `*.push.apple.com` or
    `*.notify.windows.com`. Both keys must be base64url and at most 256
    characters.
  - A body that fails validation answers `400 VALIDATION_ERROR`, and
    nothing is stored.
  - Subscriptions are keyed by endpoint. Sending one that already exists
    updates its keys and moves it to the current user, so a browser
    delivers to at most one user.
- **`DELETE /api/v1/push/subscription`** takes `{ endpoint }`. It deletes
  that endpoint only if the current user owns it and answers `204`. An
  unknown endpoint, or one owned by another user, answers `404 NOT_FOUND`
  and nothing changes.
- Signed-out requests to either method answer `401 UNAUTHORIZED`. Errors use
  the one shape `{ error: { code, message } }`.
- **Matching.** Each ingest round passes its newly created NWS and 311
  incidents to the matcher; updates to existing incidents are never passed.
  MTA service alerts are feed/map-only and do not trigger nearby push. An
  incident pushes only if it was created `ACTIVE` or `INVESTIGATING` and has
  coordinates. For each such
  incident, a user is matched when all of these hold:
  - they have at least one push subscription;
  - they have a saved location (from `PUT /api/v1/location`);
  - that location is within **1 mile** (1,609.34 m) of the incident,
    measured as great-circle distance. The boundary is inclusive.
- **Delivery.** Each matched user gets one alert per incident, sent to every
  browser they have subscribed:
  - **Title:** the incident's title.
  - **Body:** `<Severity> severity · <distance> from your saved location`.
    Distance is in miles to one decimal; under 0.1 mi reads `under 0.1 mi`.
  - **Tap:** opens `/incident_feed/<incidentId>`. The page focuses and
    navigates an open SafeWatch tab when there is one, and opens a new one
    otherwise.
  - **Tag:** the incident, so a repeat replaces the shown notification
    instead of stacking.
- **Record.** Before sending, the sender (the worker for an ingested
  incident, the web app or the worker for a resident report) writes an `Alert` for the
  incident and that user (audience `GEOFENCED_ZONE`, severity mapped from
  the incident) together with one `AlertLog` (`userId`, channel `PUSH`,
  status `PENDING`). Both are written in one statement. After sending, the
  log is `SENT` if any browser's push service accepted the push. Otherwise
  it is `FAILED`, with the reason. The alert appears in `/alerts`
  ([alert-feed](alert-feed.md)) whatever its delivery status.
- **Expired subscriptions.** A subscription whose push service answers `404`
  or `410` has expired and is deleted. So is a stored endpoint that isn't on
  a known push service: the sender never sends to it.
- **Ownership at send time.** Just before sending, the sender re-reads which
  of the user's endpoints are still theirs. An endpoint that moved to
  another user since the round began is not sent to. If none remain, nothing
  is written.
- **Isolation.** A failure to match, write or send for one user never stops
  the others. A failure of the whole step never fails the ingest round: it
  is logged and the incidents stay saved.
- **Push turned off on the server.** With push not configured, the sender
  skips matching entirely and writes nothing.
- **Resident reports.** A report filed with `POST /api/v1/incidents`
  ([self-report](../incidents/self-report.md)) is a second trigger. It goes
  through the same matching, delivery, record, expiry, ownership and
  isolation rules as an ingested incident, with these differences:
  - **Trigger: an immediate send, and a backstop.** Both end in the same
    call to the matcher, with the reporter excluded. The same two paths run
    in `pnpm dev` and in production.
    - **Immediate (web app).** Once the report is saved and the `201` has
      gone to the reporter, the web app runs the matcher for that one
      report in the same process. Nearby users get the push within seconds
      of the report being filed.
    - **Backstop sweep (worker).** The worker runs one report-push round
      every 60 seconds in `pnpm dev` and once per scheduled execution in
      production ([deploy](../deploy.md)). It reads every resident report
      filed **between 15 and 2 minutes ago** that is still `ACTIVE` or
      `INVESTIGATING`, oldest first, and matches each one. Normally the
      immediate send has already reached everyone, and the sweep sends
      nothing. It exists for a report whose immediate send never ran or
      never finished, for example when a deploy replaced the web app's
      replica mid-send. Such a report pushes 2 to about 7 minutes late.
  - **The reporter is excluded.** The user who filed the report never gets
    a push or an `Alert` for it, even when they are subscribed and their
    saved location is within the mile.
  - **Wording.** The push and its `Alert` read:
    - **Title:** `Community report`, so a resident's report is never
      mistaken for city data.
    - **Body:** `<title> approximately <x> ft. <direction> of your location`,
      for example `Downed tree approximately 1,600 ft. northeast of your
      location`.
    - `<x>` is the distance from the user's saved location in feet, rounded
      to the nearest 100 and written with a thousands separator. The 1-mile
      boundary reads `5,300`.
    - `<direction>` is where the report lies as seen from the saved location,
      as one of 8 compass points in lowercase: `north`, `northeast`, `east`,
      `southeast`, `south`, `southwest`, `west`, `northwest`. It is the
      initial great-circle bearing, and each point covers 45°.
    - Under 50 ft, which would round to 0, the body reads
      `<title> within 100 ft. of your location`, with no direction.
    - Severity is not in the text. The tap target and tag are the same as for
      an ingested incident.
  - **Re-read before matching.** Both paths load the report by id before
    matching it. The sweep re-reads each report when its turn comes, not
    only when it selects the batch, and checks its age against the time
    then, so a report that closed or passed 15 minutes while an earlier one
    was sending is skipped. They match nothing when the id is unknown, when the
    incident is not a resident report, or when it is no longer `ACTIVE` or
    `INVESTIGATING` (for example, the reporter already closed it with
    [still-there](../incidents/still-there.md)).
  - **At most one alert per user.** A user who already has an `Alert` for
    the report is skipped, so the sweep after an immediate send, or two
    sweeps that both see a report, send nothing twice.
  - **Filing never waits on push.** The immediate send starts after the
    `201` is sent. A failure in it is logged as `incident-report-push-error`
    and changes nothing for the reporter. The report keeps no record that
    its push failed. The sweep recovers it only for users who have no
    `Alert` for the report yet: a send that stopped after writing a user's
    `PENDING` record, or that recorded `FAILED`, is not retried, per
    **Record first, then send** below.
  - **Push off.** When the web app has no push configuration, it sends
    nothing. When the worker has none, the sweep reads nothing.
  - A report is only pushed in the 15 minutes after it is filed. A later
    **Still there** does not send it again. A user who saves a location
    near it, or turns push on, within those 15 minutes can still get it on
    a later sweep; after that, nobody does.

- **Installing on iPhone and iPad.** The site serves a web app manifest
  (`/manifest.webmanifest`): name and short name "SafeWatch", start URL `/`,
  `display: standalone`, white background, the accent blue `#3658e7` as theme
  color, and PNG icons at 192 and 512 px. The page also links a 180 px
  Apple touch icon. Added from Safari's Share menu, SafeWatch opens from the
  Home Screen in its own window, and the push switch works there as in any
  other browser (iOS 16.4 or later).

## Examples

| State / input | Behavior |
|---|---|
| Subscribed, saved location 0.9 mi from a new `ACTIVE` incident | One push per subscribed browser; one `Alert` + `AlertLog` (`SENT`) |
| Subscribed, saved location 1.04 mi away | Nothing sent, nothing written |
| Subscribed, no saved location | Nothing |
| Saved location 0.5 mi away, no subscription | Nothing |
| The same incident updated in a later round | No second push |
| New incident created already `RESOLVED` | Nothing |
| Two browsers subscribed, one push service answers `410` | Push on the other browser; the expired subscription deleted; log `SENT` |
| Only browser answers `410` | Subscription deleted; log `FAILED` |
| Incident 0.05 mi away, severity `HIGH` | Body `High severity · under 0.1 mi from your saved location` |
| `PUT` with an `http://` endpoint | `400 VALIDATION_ERROR` |
| `PUT` with `https://internal.service.local/hook` | `400 VALIDATION_ERROR`; nothing stored |
| `PUT` an endpoint another user holds | `200`; the endpoint now belongs to the caller |
| `DELETE` an endpoint another user holds | `404 NOT_FOUND`; their subscription is untouched |
| Permission denied in the browser prompt | Control says notifications are blocked; no request sent |
| Server without VAPID keys | Control says push isn't set up; health reports `push: { source: "off" }` |
| A resident files "Downed tree" 1,620 ft northeast of a subscribed user's saved location | Title `Community report`, body `Downed tree approximately 1,600 ft. northeast of your location`; one `Alert` + `AlertLog` |
| Report 249 ft due south of the saved location | Body `<title> approximately 200 ft. south of your location` |
| Report at bearing 22° (north) vs 23° (northeast) | `north` vs `northeast` |
| Report 30 ft away | Body `<title> within 100 ft. of your location` |
| Report exactly 1 mile away | Body `<title> approximately 5,300 ft. <direction> of your location` |
| The reporter is subscribed and their saved location is 0.1 mi from their own report | Nothing sent to them, nothing written for them |
| Subscribed user 1.2 mi from a resident's report | Nothing |
| A report is filed near a subscribed user | `201` to the reporter; the push arrives within seconds |
| The immediate send throws before recording anyone | `201` already sent; the failure is logged; the sweep sends the push 2–7 min later |
| The immediate send stops after recording a user's `PENDING` alert | That user's row stays `PENDING` in `/alerts`; the sweep skips them |
| The same report is passed to `notifyAboutReport` twice | The second run sends nothing and writes nothing |
| Someone marks the report **Still there** | No second push |
| Sweep: a report filed 4 min ago, already sent immediately | Nothing sent or written |
| Sweep: a report filed 4 min ago whose immediate send never ran, user 0.3 mi away | One push and one `Alert`, worded as above |
| Sweep: a report filed 1 min ago, not yet sent | Nothing yet: inside the 2-minute grace |
| Sweep: a report filed 16 min ago that nothing has sent | Nothing: outside the window |
| Sweep: a report filed 4 min ago and already closed | Nothing |
| Sweep: an official incident created 4 min ago | Nothing: ingest already matched it |
| Sweep with push not configured on the worker | Nothing read, nothing sent |

## Verify
- `pnpm vitest run tests/unit/web-app-manifest.test.ts` checks the manifest's
  fields, that each icon it lists is served as a PNG of that size, that an
  unlisted size is a 404, and the iPhone and iPad message.
- **iPhone drill** (needs the live site or an HTTPS tunnel; iOS 16.4+):
  1. Open the site in Safari and go to `/alerts`: the message says to add
     SafeWatch to the Home Screen, and there's no switch.
  2. Share → Add to Home Screen. The icon is the white shield on blue.
  3. Open SafeWatch from the icon, sign in, and turn on **Push**: iOS asks
     for permission, and the switch reads on.
  4. Have a second account file a report within a mile: the notification
     arrives on the iPhone within a few seconds.
- `pnpm test` covers the examples above:
  - `tests/integration/nearby-incident-push.test.ts`: the matcher, run through
    a real ingest round, with the push sender stubbed and saved locations
    faked.
  - `tests/integration/push-subscription.test.ts`: the routes.
  - `tests/integration/report-push.test.ts`: `notifyAboutReport`, with
    three users (one near, one far, and the reporter, who is
    also near). Only the near user gets one `Alert` + `AlertLog`; the title
    is `Community report` and the body has the expected feet and direction;
    a second run for the same report
    writes nothing; a closed report pushes nothing.
  - `tests/integration/report-push-round.test.ts`: the sweep, against
    PGlite with a fixed clock: the sweep examples above, including both
    window edges (2 and 15 minutes), that the reporter is excluded, that
    an immediate send followed by a sweep writes one `Alert`, and that a
    report closed or aged past 15 minutes while an earlier one was sending
    is skipped.
  - `tests/unit/worker-once.test.ts`: the report-push round runs once per
    execution, after ingest.
  - `tests/integration/self-report.test.ts`: filing schedules exactly one
    `notifyAboutReport` for the new id after the response, none when push is
    off, and a send that throws still leaves the `201` and the report.
  - `tests/unit/push-subscription.test.ts`: the browser side, with fakes for
    permission and the service worker.
- **Manual drill** (needs VAPID keys in `.env`, Upstash, and `pnpm dev`):
  1. Pick a 311 incident that is `ACTIVE` and still in the 311 feed: filed
     in the last 48 hours and not yet closed. Only such a record comes back
     as a new incident and pushes. Sign in, and save a location on the home
     page within 1 mile of it.
  2. On `/alerts`, turn on the **Push** switch and allow notifications.
  3. Delete that incident's row (`pnpm --filter @project/db exec prisma
     studio`). Within one ingest cycle (5 min), the worker ingests it again
     as new, and a notification arrives.
  4. Tap the notification. The incident opens, and the alert is on
     `/alerts`.
  5. Move the saved location more than 1 mile away and repeat. Nothing
     arrives.
- **Resident-report drill** (same setup, two browsers or phones signed in as
  different users):
  1. Both users turn push on and save locations within 1 mile of each other.
  2. User A files a report at their location. Within seconds, user B gets
     `Community report` with `<title> approximately <x> ft. <direction> of
     your location`, and the alert is on B's `/alerts`. Check the direction
     against the map. User A
     gets nothing.
  3. User B moves their saved location more than 1 mile away, and A files
     another report. Nothing arrives.
- `curl -s localhost:3000/api/health` shows `push.source` as `web-push` with
  keys set, and as `off` without them.
- **Production drill** (the live URL, two browsers or phones signed in as
  different users): `/api/health` shows `push.source: "web-push"`. Run the
  resident-report drill above. B's notification arrives within seconds, as
  it does locally, and A gets nothing.

## Constraints & decisions
- **The radius is fixed at 1 mile.** That is much tighter than the nearby
  search's 10-mile default ([nearby-and-detail](../incidents/nearby-and-detail.md)):
  a push interrupts, so it is kept to incidents close enough to matter.
  Distance uses the earth radius Redis's `GEOSEARCH` uses, so the two
  measure distance the same way.
- **Matching starts from subscribers, not from the geo index.** Each round
  makes one Postgres read of subscriptions and one `GEOPOS` for those
  users, then computes distances in code. The cost depends on the number of
  subscribed users, not on the number of incidents. The radius rule is real
  code under test, not a Redis call the tests would fake.
- **One `Alert` per incident per user.** The body carries that user's
  distance, and the schema allows many alerts per incident. The row in
  `/alerts` reads exactly what the notification said.
- **Deliveries run 8 at a time** within a round, each with a 10-second
  timeout. A slow push service delays the next poll by seconds, not by one
  timeout per match. Delivery still finishes before the next round is
  scheduled.
- **The ownership re-check narrows a race; it doesn't close it.** An endpoint
  moved by `PUT` between that read and the send itself still gets that push.
  The window is the length of one request. Closing it would mean
  serializing subscription changes with delivery, which this scale doesn't
  need.
- **Record first, then send.** A worker that dies mid-send leaves a
  `PENDING` row that still shows in `/alerts`. Nothing is retried: a missed
  push is not sent later, and the incident is still on the map and in the
  feed.
- **"New" means new to SafeWatch.** 311 publishes requests hours after they
  are filed, so a 311 incident pushes when it is ingested, not when it was
  reported. Only `ACTIVE` and `INVESTIGATING` incidents push. One that is
  already closed when first seen is not news.
- **Severity maps by rank** for the alert's color in `/alerts`:
  `CRITICAL → EMERGENCY`, `HIGH → CRITICAL`, `MEDIUM → WARNING`,
  `LOW → INFO`. The notification's text uses the incident's own word.
- **A browser belongs to the last user who subscribed it.** The endpoint is
  unique, and `PUT` moves it. Pushes for one account can never reach a
  browser that another account claimed after it. Signing out does not
  unsubscribe the browser.
- **The payload holds no user id or coordinates.** It holds the title, body,
  incident link and tag. It is encrypted for the browser, and the push
  service sees only its size and timing ([ADR-0017](../../adr/0017-web-push-notifications.md)).
- **The push service keeps an undelivered push for one hour** (`TTL`) and
  then drops it. The row in `/alerts` stays.
- **The control lives on `/alerts`**, where the delivered alerts are
  listed. It reads the VAPID public key on the server at request time, so
  one image serves any key pair.
- **`Profile.pushToken` is not used.** A user can have several browsers, and
  each Web Push subscription needs an endpoint plus two keys. A single
  column can't hold that.
- **The same VAPID key pair goes on the app and the worker job.** The app
  hands its public key to the browser, and both processes sign with the
  matching private key. A push signed with a different pair is rejected
  by the push service. Production uses its own pair, never a developer's.
- **Resident reports send from the web app; ingested incidents from the
  worker.** When a report is filed, the web app's process is already awake
  and holds the report; in production it is the only process that is.
  Waiting for the worker's next tick cost up to 5 minutes, and a queue with
  a consumer always running would need a storage account and a second
  always-on process. `after()` keeps the reporter's `201` from waiting on
  any of it. Both processes call the same package, so "who sends" is
  split across two processes while "how" is not.
  See [ADR-0022](../../adr/0022-report-push-from-the-web-app.md).
- **The sweep waits 2 minutes.** The per-user check reads before it
  writes, so an immediate send and a sweep running on the same report at
  the same moment could both send. Delivery runs 8 at a time with a
  10-second timeout each, so an immediate send finishes long before 2
  minutes for the number of subscribers this app has. Starting at 2
  minutes keeps the two paths apart without a lock. It narrows the race;
  it doesn't close it: an immediate send to more than about 100 nearby
  users whose push services all answer slowly could still be running when
  the sweep reaches the same report, and a user then could get two
  alerts. A unique claim per report and user would close it, at the cost
  of a schema change this scale doesn't need.
- **15 minutes is the sweep window.** It covers one tick plus a failed or
  slow execution, so a report filed just after one execution is still
  caught by the next, or the one after it. It matches the SOS email
  staleness cap ([sos-email](sos-email.md)). A push about a report more
  than 15 minutes old reads as news it no longer is.
- **The immediate send shares the web app's database connection.**
  Production runs `PG_POOL_MAX=1`, so while a report's pushes are being
  recorded, other requests wait for the connection. With the handful of
  subscribers this app has, that is milliseconds. At a scale where it
  isn't, sending belongs back in a worker fed by a real queue.
- **It does not depend on the app staying warm.** The report's own request
  is what wakes a replica, and `after()` runs in that replica.
  [ADR-0021](../../adr/0021-web-app-always-on.md) only removes the cold
  start before the `201`.
- **The report path is idempotent; ingest doesn't need to be.** The sweep
  sees every report from the last 15 minutes again, including ones the
  immediate send already reached. Skipping users who already hold an
  `Alert` for the incident makes that repeat harmless. Ingest passes each
  incident once, from one process, so it keeps no such check.
- **The reporter is excluded by `reporterId`, not by distance.** They are
  almost always within the mile of what they just reported, and a push
  about their own report tells them nothing.
- **"Community report" lives in the payload, not only in the app.** A
  notification is read on a lock screen, where the
  [community-report-label](../incidents/community-report-label.md) can't
  show.
- **Resident reports use feet and a direction; ingested incidents keep
  miles and severity.** Within a mile, "1,600 ft. northeast" tells you where
  to look, while "0.3 mi" only tells you how far. A resident's severity is
  their own guess, so it stays out of the text. Changing the wording for
  ingested incidents would be a separate change to this spec.
- **"Approximately" means rounded to 100 ft.** The saved location is often
  a home address rather than where the user is standing, so more precision
  would claim more than the numbers support. Eight compass points, not 16,
  for the same reason.
- **Direction and distance reveal no coordinates.** They describe the
  report relative to the user's own saved location, which the user already
  knows. The payload still holds no user id or coordinates.

- **iPhone push goes through the Home Screen, not a Safari tab.** That is
  Apple's rule: since iOS 16.4, web push is offered only to Home Screen web
  apps, and a site counts as one only when it serves a manifest with
  `display: standalone`. Every iPhone browser uses Safari's engine, so Chrome
  on iPhone is the same. The icons are drawn by code at request time so the
  repo holds no image files to keep in step with the brand colors.

## Out of scope
- Notifying anyone about a report after it is filed: on **Still there**, on
  closing or on expiry. No spec.
- A different radius, quiet hours or rate-limiting for resident reports: the
  ingest rules above apply. No spec.
- SMS or email delivery, quiet hours, per-category filters, a user-set
  radius, and native apps: no spec.
- Rate-limiting or batching pushes when many incidents arrive in one round:
  no spec.
- Unsubscribing on sign-out, and the service worker's
  `pushsubscriptionchange` event (the resync on `/alerts` covers a rotated
  subscription): no spec.
- Saving a location: [user-location](../location/user-location.md).
- The `/alerts` screen itself: [alert-feed](alert-feed.md).
- Ingesting incidents: [public-feed-ingestion](../incidents/public-feed-ingestion.md).
