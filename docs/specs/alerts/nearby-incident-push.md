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
- `apps/web/app/alerts/push-toggle.tsx`: the on/off control at the top of `/alerts`
- `apps/web/app/alerts/push-subscription.ts`: the browser side (permission,
  service worker, subscribe, unsubscribe, resync) and its two requests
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
- `apps/worker/src/nearby-push.ts`: matching and delivery
- `apps/worker/src/ingest/run.ts`: passes each round's newly created
  incidents to `notifyNearbyUsers`
- `apps/web/app/api/v1/incidents/route.ts`: after a resident files a report,
  queues an `incident.reported` job
- `apps/worker/src/report-push.ts`: handles `incident.reported`, re-reads the
  report and passes it to `notifyNearbyUsers`, excluding the reporter
- `apps/worker/src/index.ts`: routes queue messages by `type`

## Behavior
- **Turning push on.** On `/alerts`, a signed-in user presses **Turn on**.
  The browser asks for notification permission. When it is granted, the page
  registers `/sw.js`, subscribes with the server's VAPID public key and sends
  the subscription to `PUT /api/v1/push/subscription`. The control then
  reads **On for this browser** with a **Turn off** button.
- **Denying permission.** If permission is denied, the control says
  notifications are blocked for this site and how to allow them. If the
  prompt is dismissed, the control stays off. Nothing else in the app
  changes.
- **Turning push off.** **Turn off** sends `DELETE /api/v1/push/subscription`
  and then unsubscribes the browser. If the request fails, the control stays
  on and shows the error. A `404` (the server doesn't hold this browser for
  this user) counts as already off.
- **When the control is unavailable.** A browser without service workers or
  the Push API is told it can't receive push notifications. When the server
  has no VAPID keys, the control says push isn't set up on this server, and
  no subscription is possible.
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
- **Matching.** Each ingest round passes the incidents it created to the
  matcher; updates to existing incidents are never passed. An incident
  pushes only if it was created `ACTIVE` or `INVESTIGATING`. For each such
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
- **Record.** Before sending, the worker writes an `Alert` for the
  incident and that user (audience `GEOFENCED_ZONE`, severity mapped from
  the incident) together with one `AlertLog` (`userId`, channel `PUSH`,
  status `PENDING`). Both are written in one statement. After sending, the
  log is `SENT` if any browser's push service accepted the push. Otherwise
  it is `FAILED`, with the reason. The alert appears in `/alerts`
  ([alert-feed](alert-feed.md)) whatever its delivery status.
- **Expired subscriptions.** A subscription whose push service answers `404`
  or `410` has expired and is deleted. So is a stored endpoint that isn't on
  a known push service: the worker never sends to it.
- **Ownership at send time.** Just before sending, the worker re-reads which
  of the user's endpoints are still theirs. An endpoint that moved to
  another user since the round began is not sent to. If none remain, nothing
  is written.
- **Isolation.** A failure to match, write or send for one user never stops
  the others. A failure of the whole step never fails the ingest round: it
  is logged and the incidents stay saved.
- **Push turned off on the server.** With push not configured, the worker
  skips matching entirely and writes nothing.
- **Resident reports.** A report filed with `POST /api/v1/incidents`
  ([self-report](../incidents/self-report.md)) is a second trigger. It goes
  through the same matching, delivery, record, expiry, ownership and
  isolation rules as an ingested incident, with these differences:
  - **Trigger.** Once the report is saved, the web app queues one job,
    `{ type: "incident.reported", incidentId }`. The worker takes it from the
    queue, usually within seconds, and matches that one report.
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
  - **Re-read before matching.** The worker loads the report by id when it
    handles the job. It matches nothing when the id is unknown, when the
    incident is not a resident report, or when it is no longer `ACTIVE` or
    `INVESTIGATING` (for example, the reporter already closed it with
    [still-there](../incidents/still-there.md)).
  - **At most one alert per user.** A user who already has an `Alert` for
    the report is skipped, so a job that is delivered twice sends nothing
    twice.
  - **Filing never waits on push.** The job is queued after the report is
    saved. A failure to queue it is logged, and the request still answers
    `201` with the report. The report keeps no record that its push was lost.
  - **Push off.** When the web app has no push configuration, it queues
    nothing.
  - A report is pushed once, when it is filed. A later **Still there** does
    not send it again.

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
| Queueing the job fails | `201` with the report; the failure is logged; no push |
| The reporter closes the report before the worker handles the job | Nothing sent |
| The same `incident.reported` job is handled twice | The second run sends nothing and writes nothing |
| Someone marks the report **Still there** | No second push |

## Verify
- `pnpm test` covers the examples above:
  - `tests/integration/nearby-incident-push.test.ts`: the matcher, run through
    a real ingest round, with the push sender stubbed and saved locations
    faked.
  - `tests/integration/push-subscription.test.ts`: the routes.
  - `tests/integration/report-push.test.ts`: the `incident.reported`
    handler, with three users (one near, one far, and the reporter, who is
    also near). Only the near user gets one `Alert` + `AlertLog`; the title
    is `Community report` and the body has the expected feet and direction;
    a second run of the same job
    writes nothing; a closed report pushes nothing.
  - `tests/integration/self-report.test.ts`: filing queues exactly one
    `incident.reported` job for the new id, and a queue that throws still
    answers `201` with the report saved.
  - `tests/unit/push-subscription.test.ts`: the browser side, with fakes for
    permission and the service worker.
- **Manual drill** (needs VAPID keys in `.env`, Upstash, and `pnpm dev`):
  1. Pick a 311 incident that is `ACTIVE` and still in the 311 feed: filed
     in the last 72 hours and not yet closed. Only such a record comes back
     as a new incident and pushes. Sign in, and save a location on the home
     page within 1 mile of it.
  2. On `/alerts`, press **Turn on** and allow notifications.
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
- **Production stays off until resident reports have a production path.**
  The scheduled worker ([deploy](../deploy.md)) runs ingest-time matching,
  but the `incident.reported` job travels through a queue that only
  `pnpm dev` serves. Leave the `WEB_PUSH_*` variables unset in production,
  so the control says push isn't set up instead of taking subscriptions
  whose resident-report pushes never arrive.

- **The worker sends every push; the web app only queues.** Sending from the
  request would hold the reporter's `201` behind up to one 10-second timeout
  per match, and would split "who sends push" across two processes. The job
  carries only the incident id. The worker re-reads everything else, so a
  stale or forged message can't change what is sent.
- **The report path is idempotent; ingest doesn't need to be.** The queue
  delivers at least once: a worker that stops after sending and before
  deleting the message gets it again. Skipping users who already hold an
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
