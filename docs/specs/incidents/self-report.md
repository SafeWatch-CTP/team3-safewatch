---
type: feature
---
# A signed-in user can report an incident themselves, and it appears on the map and in the feed

## Why
Every incident comes from NWS or 311; a person standing in front of a hazard the city hasn't logged has no way to put it on the map; a report from a neighbor is useful even unverified, and the row carries the `source` value a later card or pin can tell it apart by.

## Where it lives
- packages/db/prisma/schema/incident.prisma: the nullable reporter relation on Incident.
- packages/db/prisma/schema/migrations/<ts>_add_incident_reporter/migration.sql: the forward-only migration that adds the column, its foreign key and its index.
- packages/domain/src/zod_schemas/incidents.ts: CreateSelfReportSchema.
- packages/domain/src/queries/incidents.ts: createSelfReport, which writes the row and indexes its coordinates.
- apps/web/app/api/v1/incidents/route.ts: POST, the only way a report enters the system.
- apps/web/app/_components/report-request.ts: the browser's POST, and the message shown for each status it can get back.
- apps/web/app/_components/report-form.tsx: the type tiles, title, severity, description (visibly labelled "Details (optional)"), the
  client-side title check and the error line. Carries the voice button described in
  [voice-report](voice-report.md).
- apps/web/app/_components/report-fab.tsx: the round report control and the sheet it opens.
- apps/web/app/_components/map-screen.tsx: where that control sits on the home map.

## Behavior
- The acting user comes from currentUserId() (see auth.md). A userId in the body is ignored, not rejected — issue #39 is explicit, and a 400 would tell an attacker their probe was noticed.
- Signed out: 401 UNAUTHORIZED. Mirror the shape in contacts/route.ts exactly.
- Valid report: 201 with the created incident.
- Validation failure: 400 VALIDATION_ERROR with the first zod issue's message, and nothing written.
- The system sets, never the client: source, status = ACTIVE, createdAt, ttlExpiresAt, the reporter id. externalId stays null — it's the city-feed dedupe key. verifiedAt stays null, which is what makes it a community report rather than a confirmed one.
- The row is written and its coordinates indexed in Redis. Copy the worker's posture at incidents.ts:24-28: the index failing is logged, not fatal, because Postgres is the source of truth. Say that explicitly, because the alternative (failing the request) is a defensible choice someone will otherwise "fix".
- The form is reached from a round control on the home map, above the bottom navigation and clear of the SOS dial in its center; from 768px the navigation is a rail on the left, so the control sits near the bottom-right corner of the map, clear of the OpenStreetMap attribution. The home page renders the map only for a signed-in user, so a caller who can see the control holds a session. The sheet is a `<dialog>` opened with showModal(), which is what gives it Escape to close and keyboard focus kept inside.
- The control is a disc carrying a megaphone, with the word "Report" under it, in the bottom navigation's own dark blue gradient so the two read as one set of controls. It is deliberately not red: red is the app's emergency color and belongs to the SOS dial, and a report is not an emergency call.
- Coordinates come from the device at submit time, not from a map pick: the form has no address field, so `address` stays null on a report and keeps carrying the ingested feeds' value. Permission refused is reported in the form, and nothing is sent.
- Category is picked from six tiles, each standing for one enum value: Fire, Traffic, Crime, Weather,
  Medical and Other. The tiles are the person's words; the enum values are the schema's. UNCATEGORIZED
  is not offered, being the column default for ingested rows, and submit stays disabled until a tile
  is chosen.
- Severity offers LOW, MEDIUM and HIGH only, typed against the submit schema so offering CRITICAL is a
  type error rather than a request the route rejects.
- A blank title is reported by the form before anything is sent, and the other fields keep what was typed. The route's 400 stays the backstop.
- A successful submit calls router.refresh(), so the reporter sees their own card at once; everyone else waits for the poll.
Visibility: other users see it on the feed's next 60-second refresh, not instantly (incident-feed.md).

## Examples

| State / input | Behavior |
|---|---|
| Signed-in user posts title, category, severity, description, and coordinates. | 201, incident created with source = the community value, reporter = session user, verifiedAt null |
| Body includes userId of another user | 201, incident attributed to the session user, the body's id never read |
| latitude: 91 | 400 VALIDATION_ERROR, no row written |
| No session | 401 UNAUTHORIZED, no row written |
| title: "" | 400 VALIDATION_ERROR, no row written |
| Redis unreachable | 201, incident in Postgres, index failure logged as a warning. |

## Verify
- Run `pnpm vitest run tests/integration/self-report.test.ts` for the endpoint (attribution, the ignored body id, coordinate rejection, the signed-out path) and `pnpm test` for the schema rules.
- Run `pnpm vitest run tests/unit/report-request.test.ts` for the browser side: the request shape, and the message shown for a 400, a 500, a timeout and an unreachable server.
- Signed-out curl check with `pnpm dev` running, which proves the auth path rather than asserting it:
  `curl -i -X POST localhost:3000/api/v1/incidents -H 'content-type: application/json' -d '{"title":"x","category":"OTHER","severity":"LOW","latitude":40.7,"longitude":-74}'` returns 401 and `{ "error": { "code": "UNAUTHORIZED", … } }`, and no row is written.
- Manual check with `pnpm dev` running, two browsers signed in as different users:
  - Report a hazard in the first browser and confirm the response is 201 and the card appears immediately in its own feed.
  - Without touching the second browser, wait up to 60 seconds and confirm the pin and the feed card appear there.
  - Keyboard only: Tab reaches the Report button, every field in the form and the submit control, Enter follows them, and every stop shows a visible outline.
  - At 768px and 1280px, the Report button sits near the bottom-right of the map without covering the OpenStreetMap attribution, and at 360px it is still above the nav dock.
  - Submit with an empty title and confirm the form reports it without clearing the other fields.
  - Stop the database and submit: the form shows the error state and the page does not crash.

## Constraints & decisions
- The reporter column is nullable, and deleting a user sets it to null rather than deleting their reports. Every NWS, 311 and `DEMO_CAD` row predates the column, and a hazard other people are relying on does not disappear because an account did. The column that caused [2026-11-17](../../postmortems/2026-11-17-deleted-migration-left-a-column-behind.md) was `NOT NULL`, which is the mistake this avoids.
- The acting user comes from the identity seam, never the request body. A body carrying another user's id is ignored rather than rejected, so a probe learns nothing from the response.
- Reports carry `source` `USER_REPORT`. The seed's demo reports use a different source value, because the seed deletes by source and must never remove a report made by hand in the browser.
- `externalId` stays null on a report. It is the public feeds' deduplication key, and a unique constraint shared with user input would let one report block another.
- `verifiedAt` stays null. It means a public service agency confirmed the event, and nothing about a community report has been confirmed.
- `ttlExpiresAt` is set to two hours after filing. The worker expires the report then unless someone nearby says it's still there; see [still-there](still-there.md).
- The form offers `LOW`, `MEDIUM` and `HIGH`. `CRITICAL` belongs to verified agency feeds, so one unverified report cannot outrank a confirmed structural fire with occupants inside.
- A report is written to Postgres and then indexed in Redis. A failed index is logged and the request still succeeds, because Postgres is the source of truth and the feed reads it directly; only radius search is degraded until the next write. This matches the ingest worker's posture and the dependency accepted in [ADR-0012](../../adr 0012-upstash-redis-cloud-dependency.md).
- Reports are not deduplicated. Ten people reporting one pothole produce ten incidents; clustering is a map concern with no spec yet.
- A report cannot be edited or deleted by its author. `Incident` has no `deletedAt`, so the soft-delete rule does not reach it, and withdrawing a pin other people are acting on is a moderation question this spec does not
answer.
- There is no rate limit. A signed-in user can submit reports in a loop, and nothing throttles or flags that; adding a limit is a later decision, not an oversight.
- Validation and the create query live in `packages/domain`, and the route only shapes the response, per [ADR-0009](../../adr/0009-domain-web-only.md).
- The submit schema is its own schema, not the existing `CreateIncidentSchema`.That one carries `radiusInMiles` for the push geosearch and a `message`field, and has no description or address; it answers the alert path, not this one.
- Incidents are public data with no owning user, so reads are not scoped to the reporter: every signed-in user sees every report. Only the write is attributed.

## Out of scope
- Recording and playing back a voice note while filing, which the form carries; see [voice-report](voice-report.md).
- The "Community report" label that tells a report apart from city data on its feed card, map popup and detail page; see [community-report-label](community-report-label.md).
- Moderation, flagging and takedown of a report; no spec yet.
- Photo or file attachments on a report; no spec yet.
- The push to nearby subscribed users when a report is filed; see [nearby-incident-push](../alerts/nearby-incident-push.md).
- A generated title or summary from the reporter's text; no spec yet, despite the forward reference in `apps/migrate/src/dispatch-csv.ts`.
- Clustering or deduplicating reports of the same hazard; no spec yet.
- Closing a report, by its reporter, by people nearby, or by expiry; see [still-there](still-there.md). Editing a report's other fields as it develops; no spec yet.
- The feed and detail views a report appears in — see [incident-feed](incident-feed.md).
- The map and its pins — see [incident-map](incident-map.md).
- The JSON nearby and detail APIs — see [nearby-and-detail](nearby-and-detail.md).

## Admission

Malformed JSON returns 400. Under a Postgres user row lock, at most five
community reports per rolling minute per account can commit across replicas.
Excess requests return 429 with Retry-After 60 and skip indexing and push.
Database failures deny admission with a generic 500. The UI supplies no stable
submission key, so identical content can represent independent reports and
each submission counts.
