---
type: feature
---
# People near a resident's report can say it is still there or not there, and a report nobody confirms expires

## Why
A resident's report stays on the map until something closes it, and nothing
did: a hazard cleared an hour ago looks the same as one happening now. People
standing near it can tell, so they can answer **Still there** or **Not there**,
as drivers do on Waze. Three people saying it's gone closes it, the person who
filed it can close it themselves, and a report nobody has confirmed in two
hours expires on its own. Official incidents are left alone: their sources
already open and close them.

## Where it lives
- `packages/db/prisma/schema/incident.prisma`: the `IncidentMark` model (one
  row per user per incident, with the answer), its back relations on
  `Incident` and `User`, and `Incident.lastConfirmedAt`.
- `packages/db/prisma/schema/migrations/<ts>_add_incident_marks/migration.sql`:
  creates the table, its unique key and index, adds `lastConfirmedAt`, and
  backfills `ttlExpiresAt` on existing resident reports.
- `packages/domain/src/zod_schemas/incidents.ts`: `MarkIncidentSchema`.
- `packages/domain/src/queries/incident-marks.ts`: `markIncident`,
  `unmarkIncident`, `getMarkSummary`, and the three constants
  `MARK_RADIUS_MILES`, `NOT_THERE_TO_RESOLVE` and `REPORT_TTL_MS`.
- `packages/domain/src/geo.ts`: `milesBetween`, moved from
  `apps/web/app/incident_feed/distance.ts` so the server check and the
  distance tile share one formula. The tile's behavior doesn't change.
- `packages/domain/src/queries/incidents.ts`: `createSelfReport` sets
  `ttlExpiresAt`; `getIncidentDetail` also returns `isCommunityReport` (which
  decides whether the section is shown), `reporterId`, `lastConfirmedAt` and
  `ttlExpiresAt`.
- `apps/web/app/api/v1/incidents/[id]/mark/route.ts`: `PUT` to answer,
  `DELETE` to take an answer back.
- `apps/web/app/incident_feed/[id]/page.tsx`: renders the buttons for an open
  resident report, and passes in whether the viewer is its reporter.
- `apps/web/app/incident_feed/still-there-section.tsx`: loads the counts for
  the page in their own Suspense boundary, with a skeleton.
- `apps/web/app/incident_feed/still-there-buttons.tsx`: the two buttons, the
  position request, the counts line and the live status message.
- `apps/web/app/incident_feed/mark-request.ts`: the browser's `PUT` and
  `DELETE`, the wording of the counts line and of each result.
- `apps/worker/src/expiry.ts`: `runExpiryRound`, the pass that expires
  unconfirmed resident reports. `apps/worker/src/index.ts` runs it every 5
  minutes in `pnpm dev`; `apps/worker/src/once.ts` runs it once per
  scheduled execution in production ([deploy](../deploy.md)).

## Behavior

**Which incidents take answers**
- Only resident reports (`source` = `USER_REPORT`) that are still open
  (`ACTIVE` or `INVESTIGATING`). The buttons are rendered only for those.
- An official incident (any other source) shows no buttons. An answer sent for
  one anyway gets 403 `NOT_MARKABLE`, and nothing is written.
- A resident report without coordinates cannot be distance-checked, so it
  also gets 403 `NOT_MARKABLE` for anyone other than its reporter.
- A resident report that is already resolved or expired shows its status and
  no buttons. An answer sent for one gets 409 `CONFLICT`.

**Answering**
- The detail page shows **Still there** and **Not there** under the report.
  Tapping one answers. Tapping the other switches. Tapping the selected one
  again takes the answer back. Each user has at most one answer per incident.
- Answering asks the browser for the device position when the button is
  tapped, not when the page loads. It accepts a position under a minute old
  and gives up after 8 seconds, as the distance tile does.
- The server checks the position against the incident's coordinates. More
  than 0.5 mi away (`MARK_RADIUS_MILES`) gets 403 `TOO_FAR`, and nothing is
  written. The position is used for that check only: it is not stored on the
  mark, not saved elsewhere and not logged.
- If the position is refused, unavailable or times out, nothing is sent, and
  the page says the answer needs the device's location to check the user is
  nearby.
- Sending the same answer again changes nothing and returns 200, once the
  checks above pass: the position is checked first, so a repeat with no
  position or from too far away still gets the 400 or 403.
- Taking an answer back (`DELETE`) needs no position, and deletes the user's
  mark. It does not undo anything the mark already caused (see below).

**Still there**
- Sets the report's `lastConfirmedAt` to now and pushes `ttlExpiresAt` to now
  + 2 hours (`REPORT_TTL_MS`) if that is later than its current value.
- Resets the Not there count: only Not there marks made after
  `lastConfirmedAt` count toward closing the report.

**Not there**
- When 3 different users (`NOT_THERE_TO_RESOLVE`) have current Not there marks
  made after `lastConfirmedAt` (or after creation if it was never confirmed),
  the report is resolved: `status` = `RESOLVED`, `resolvedAt` = now, and one
  `IncidentUpdate` reads "Closed: 3 people nearby said it's no longer there."
- The person who filed the report (`reporterId` = the session user) can
  close it at any distance: their Not there resolves it at once, and its
  `IncidentUpdate` reads "Closed by the person who reported it." Their Still
  there follows the same 0.5 mi rule as everyone else's.
- The mark, the status change and the `IncidentUpdate` are written in one
  transaction. Two answers arriving together that would both be the third
  close the report once and write one `IncidentUpdate`: the status change is
  conditional on the report still being open.
- Answers on one report are applied one at a time, holding a lock on the
  report's row, and each is stamped after the lock is taken and strictly
  after every earlier answer and confirmation on that report. The stamps
  follow the order the answers were applied in, so a Still there that waited
  for the lock still resets the Not there marks before it, and a Not there in
  the same millisecond as a Still there still counts.

**Expiry**
- A resident report gets `ttlExpiresAt` = creation + 2 hours when it is filed.
- Every 5 minutes the worker expires open resident reports whose
  `ttlExpiresAt` has passed: `status` = `EXPIRED`, plus one `IncidentUpdate`
  per report reading "Expired: no one confirmed it in 2 hours.", each pair in
  one transaction. A failed round is logged and the loop keeps running.
- A round works through due reports in batches of 100 against one cutoff
  time until none are left, so a backlog clears in one round.
- A resident report with no `ttlExpiresAt` (filed by the previous web version
  while a deploy ran, after the migration's backfill) is due 2 hours after it
  was filed.
- Official incidents are never touched by this pass.

**What the reader sees**
- Under the buttons, one line: "Confirmed by N people · M say it's gone ·
  Last confirmed 12 min ago". N counts current Still there marks. M counts
  the Not there marks that count toward closing (made after the last
  confirmation). A part with nothing to report is left out, so a new report
  reads "No one has confirmed this yet".
- The viewer's own answer shows as the pressed button.
- A tap applies at once: the pressed button and the counts change before the
  server answers. If the position is refused or the server refuses the
  answer, they go back to what they were and the live region says why ("Your
  answer wasn't saved. …"). Whether the report closes is never predicted;
  the server's reply replaces the guess.
- The section loads separately from the rest of the page: a skeleton while
  the counts load, and a retry card in its place if they fail to load.
- The counts come from one database read, so they never mix figures from
  before and after an answer that landed during the read.
- Every result (answer saved, switched, taken back, too far, location off,
  report closed) is announced in a polite live region, and the counts line
  updates without reloading the page. The region is on the page from the
  first render, so the first result is read too.
- While an answer is in flight the buttons stay focusable and ignore presses
  (`aria-disabled`). When the answer closes the report, the buttons go and,
  if one of them still had focus, it moves to the section's heading.
- A resolved or expired report leaves the feed on its next 60-second
  refresh, and the map the next time it is loaded (the map does not poll),
  since both list open incidents only. Its detail page stays
  reachable by link and shows the status and the new timeline entry.

**Errors**
- Signed out: 401 `UNAUTHORIZED`. (The detail page itself redirects a
  signed-out visitor, so only a direct API call sees this.)
- Malformed id, an `answer` other than `STILL_THERE` / `NOT_THERE`, or
  coordinates out of range: 400 `VALIDATION_ERROR`.
- Coordinates missing: 400 `VALIDATION_ERROR`, except on the reporter's own
  Not there, which doesn't need them.
- Unknown id: 404 `NOT_FOUND`.
- Every error has the shape `{ error: { code, message } }` (see
  [web.md](../web.md)).

## Examples

| State / input | Behavior |
|---|---|
| Open resident report, user 0.2 mi away answers Still there | 200; mark saved; `lastConfirmedAt` = now; `ttlExpiresAt` = now + 2 h |
| Open resident report with 2 Not there marks; a 3rd user 0.3 mi away answers Not there | 200; status `RESOLVED`, `resolvedAt` set, one "Closed: 3 people…" update |
| Same user sends Not there twice | 200 both times; still one mark; count unchanged |
| 2 Not there, then Still there from another user, then 2 more Not there | Report stays open; the 3rd Not there after the Still there resolves it |
| User switches their Not there to Still there | Their Not there mark is gone; `lastConfirmedAt` = now |
| Reporter, 4 mi away, answers Not there with no coordinates | 200; status `RESOLVED`, one "Closed by the person who reported it." update |
| Reporter, 4 mi away, answers Still there | 403 `TOO_FAR`, nothing written |
| User 0.6 mi away answers Not there | 403 `TOO_FAR`, nothing written |
| Answer for an NWS alert | 403 `NOT_MARKABLE`, nothing written |
| Nearby answer for a resident report without coordinates | 403 `NOT_MARKABLE`, nothing written |
| Answer for a resident report already `RESOLVED` | 409 `CONFLICT`, nothing written |
| Two concurrent 3rd Not there marks | One status change, one `IncidentUpdate` |
| Resident report filed 2 h 1 min ago, never confirmed | Next expiry pass: `EXPIRED`, one "Expired…" update |
| Resident report filed 3 h ago, confirmed 1 h ago | Expiry pass leaves it open |
| Official incident created 3 h ago | Expiry pass leaves it open |
| No session | 401 `UNAUTHORIZED` |
| Unknown incident id | 404 `NOT_FOUND` |

## Verify
- `pnpm vitest run tests/integration/still-there.test.ts`: every row of the
  Examples table above the expiry rows, against PGlite, including the
  concurrent-third-mark case and a check that the mark row stores no
  coordinates.
- `pnpm vitest run tests/integration/report-expiry.test.ts`: the expiry rows,
  calling the worker's pass directly with a fixed clock.
- `pnpm vitest run tests/unit/geo.test.ts`: `milesBetween` at the 0.5 mi
  boundary. The distance tile's existing cases now import it from domain.
- `pnpm vitest run tests/unit/mark-request.test.ts`: the request shapes (no
  position on the reporter's own Not there, no body on `DELETE`), refusal
  messages, and the counts and result wording.
- Signed-out curl check with `pnpm dev` running:
  `curl -i -X PUT localhost:3000/api/v1/incidents/x/mark -H 'content-type: application/json' -d '{"answer":"NOT_THERE","latitude":40.7,"longitude":-74}'`
  returns 401 and `{ "error": { "code": "UNAUTHORIZED", … } }`.
- Manual check with `pnpm dev` running and four browsers signed in as
  different users, their positions overridden (DevTools → Sensors) to within
  0.5 mi of a report:
  - File a report in the first browser. Answer Not there in the second and
    third; reload the map and it is still there. Answer Not there in the
    fourth: within 60 seconds it leaves the feed, a reload of the map no
    longer shows it, and its detail page shows "Resolved" and the timeline
    entry.
  - File another report and close it from the reporting browser with its
    position set 5 mi away: it closes at once.
  - Set a browser's position 1 mi away and answer: the page says it is too
    far, and the counts don't change.
  - Block location for the site and answer: the page says location is needed,
    and the Network tab shows no request.
  - Open an NWS or 311 incident: no buttons.
  - Keyboard only: Tab reaches both buttons, Enter and Space press them, the
    pressed one is announced as pressed, and each result is read out.

## Constraints & decisions
- **Only resident reports.** Weather alerts, 311 and dispatch incidents are
  opened and closed by their sources (see
  [public-feed-ingestion](public-feed-ingestion.md)). Letting marks close one
  would let a few people hide a real warning.
- **Not there means "gone", whatever the reason.** A false report and a
  finished one get the same answer, because a reader acts the same on both.
  The difference would only matter for reporter reputation, which doesn't
  exist.
- **Device position, checked on the server, not stored.** The saved location
  is not used because anyone can type in any address. The position is
  supplied by the browser, so someone determined can fake it; the radius
  stops casual answers from across the city, not a spoofing attack. Device
  accuracy is ignored: the check is the reported point against the
  incident's point.
- **The reporter's Not there skips the radius.** They have seen the hazard
  already and often leave before it clears. Their Still there does not skip
  it, so a reporter can't keep their own report alive from home.
- **403 for an official incident or a far-away user, not 404.** Incidents are
  public, so the incident's existence is no secret; the request is refused,
  not unknown. Unknown ids still get 404.
- **`lastConfirmedAt` is a column, not a query over marks.** Taking back a
  Still there doesn't reopen the Not there count or shorten the expiry,
  because the confirmation did happen. A column keeps that simple and keeps
  the count a single indexed query.
- **`ttlExpiresAt` is now written and read.** [self-report](self-report.md)
  left it null because nothing read it. This feature is what reads it, so
  setting it is now accurate.
- **Expiry uses `EXPIRED`; marks use `RESOLVED`.** `EXPIRED` already exists
  for stale entries, and it keeps "nobody confirmed it" apart from "people
  said it's gone" in the data, though the feed and map treat both as closed.
- **Marks are hard-deleted when taken back.** `IncidentMark` has no
  `deletedAt`, so the soft-delete rule doesn't apply. What a mark caused is
  recorded on the incident and its timeline.
- **The three numbers live in domain.** `MARK_RADIUS_MILES` = 0.5,
  `NOT_THERE_TO_RESOLVE` = 3, `REPORT_TTL_MS` = 2 hours. The worker compares
  `ttlExpiresAt` against now, which keeps it clear of `packages/domain` per
  [ADR-0009](../../adr/0009-domain-web-only.md). Its one copy of the 2 hours
  is for reports with no `ttlExpiresAt`, which only a deploy's cutover
  produces; retuning `REPORT_TTL_MS` means changing it too.
- **Switching answers can extend a report.** A user going Still there → Not
  there → Still there confirms it twice. There is no rate limit on any route
  in this app, and this one doesn't start one.
- **The migration backfills.** Existing resident reports get `ttlExpiresAt` =
  `createdAt` + 2 hours, so any older than that expire on the first pass. The
  migration is forward-only, like every other.
- **Redis is not touched.** A closed report can stay in the geo index, as
  closed ingested ones do. Radius search filters on status in Postgres (see
  [nearby-and-detail](nearby-and-detail.md)).

## Out of scope
- Up/down voting, quality scores, reporter reputation or weighting answers by
  user; no spec.
- Showing who answered; answers are counted, never listed.
- Answering from the map popup. The popup's only action stays "Full report";
  see [incident-map](incident-map.md).
- Prompting people near a report to answer as they pass; no spec.
- Notifying the reporter when their report is confirmed, closed or expires;
  no spec.
- Moderation and takedown of a report; no spec.
- Expiry for official incidents, which follow their sources; see
  [public-feed-ingestion](public-feed-ingestion.md).
- Removing closed incidents from the Redis index; see
  [nearby-and-detail](nearby-and-detail.md).
- Seeded demo reports (`DEMO_CAD`) take no answers and don't expire: they are
  not `USER_REPORT` rows.
- Filing a report; see [self-report](self-report.md).
