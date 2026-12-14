---
type: feature
---
# New York public alerts and 311 reports are ingested into incidents automatically, so the Feed tab fills without manual entry

## Why
The Feed tab ([incident-feed.md](incident-feed.md)) only shows what is in the
`Incident` table. Pulling open public data for New York City into that table
keeps the feed populated with real, current events — weather warnings and
safety-relevant city reports and transit alerts — before live dispatch audio
is available.

## Where it lives
- `apps/worker/src/ingest/nws.ts`: fetches National Weather Service alerts for
  New York City and turns each into an incident record.
- `apps/worker/src/ingest/nyc311.ts`: fetches recent NYC 311 service requests
  and turns the safety-relevant ones into incident records.
- `apps/worker/src/ingest/mta.ts`: reads the MTA GTFS-Realtime service-alert
  feed and its static subway stops to turn active alerts into incident records.
- `apps/worker/src/ingest/run.ts`: the polling loop that runs all three sources,
  saves their records and hands the round's new incidents to the nearby push.
- `apps/worker/src/incidents.ts`: `upsertIncident`, the single write path that
  saves a record, indexes coordinates when present and returns the row it
  created;
  `resolveMissing` and `resolveAgedOut`, which close a source's incidents that
  it no longer reports.
- `apps/worker/src/index.ts`: starts the polling loop alongside the job queue.
- `apps/worker/src/once.ts`: runs one round of each worker loop (ingest,
  report push, summaries, expiry, SOS email), then exits. The entrypoint a scheduled job uses, where a process that never
  ends has nowhere to run.
- `Incident.externalId` (unique) and `Incident.source` in the Prisma schema
  carry the de-duplication key. Incident coordinates are nullable so alerts
  without a reliable map location can remain in the feed.

## Behavior
**Polling.** The worker runs NWS, NYC 311 and MTA every 5 minutes. A source
that fails (network error, non-200, unparseable body) is logged and skipped
for that round; the other sources and the next round are unaffected. No error
reaches the web app.

**NWS alerts** (`source = "nws"`).
- Requests all active alerts for New York State (`area=NY`) with a descriptive
  `User-Agent`, as the service requires.
- `externalId` is `nws:<alert id>`; `title` is the alert's event name
  (for example "Flood Warning"); `description` is the alert's own description,
  the WHAT / WHERE / WHEN / IMPACTS text, falling back to its headline when the
  alert carries no description; `category` is `SEVERE_WEATHER`.
- Severity maps from the alert's severity: Extreme → `CRITICAL`,
  Severe → `HIGH`, Moderate → `MEDIUM`, anything else → `LOW`.
- Coordinates are the centre of the alert's bounding box: its own polygon when
  it has one, otherwise the union of its affected zones (each zone's geometry is
  fetched once and kept for the life of the worker). An alert whose location
  cannot be determined is skipped.
- An alert that has expired or been cancelled by the next poll is set to
  `RESOLVED`.

**NYC 311** (`source = "nyc311"`).
- Requests service requests created in the last 48 hours, newest first, up to
  500 per round.
- Only these complaint types are ingested, each with a fixed category; every
  other type is ignored because it is not a safety event:

  | Complaint type | Category |
  |---|---|
  | Non-Emergency Police Matter | `CRIME` |
  | SAFETY | `OTHER` |
  | Traffic Signal Condition | `TRAFFIC_HAZARD` |
  | Damaged Tree | `TRAFFIC_HAZARD` |

- `externalId` is `nyc311:<unique_key>`; `title` is the complaint type and
  descriptor; `address` is the incident address when present; severity is
  always `LOW`.
- A request without usable latitude and longitude is skipped.
- A request whose 311 status is "Closed" is saved as `RESOLVED`; every other
  status is `ACTIVE`.
- **Aging out.** Every round, after the 311 records are saved, each open
  (`ACTIVE` or `INVESTIGATING`) 311 incident whose `createdAt` is 48 hours or
  more before now is set to `RESOLVED`, with `resolvedAt` set to now, unless
  that round's 311 response included it. It leaves the Feed and the map from
  then on. The fetch and the age-out use the same round time. This runs even
  when the 311 request failed that round, because it needs only the clock and
  the database. Incidents from other sources are never aged out here.

**MTA service alerts** (`source = "mta"`).
- Requests the current MTA service-alert GTFS-Realtime feed. Its entity id is
  the de-duplication key: `externalId` is `mta:<entity id>`.
- The English header is the title and the English description is the body;
  when the header is absent, the first description line is the title.
- Each alert is `TRAFFIC_HAZARD` / `LOW`. Its status is `ACTIVE` while one of
  its active periods includes the current time. Alerts outside their active
  periods are not ingested, and an active MTA incident missing from a
  successfully fetched feed becomes `RESOLVED`.
- Alert start time is `createdAt`; when the feed has no start time, the first
  ingest time is used. A later update to the same entity refreshes its title,
  description, status and location without creating another incident.
- The worker caches the official subway static GTFS `stops.txt` for 24 hours.
  An alert's **candidate stations** are its distinct affected stop ids that
  resolve to a stop with coordinates. The alert's point, and its `address`
  (the station's name), come from them:
  - **One candidate:** that station.
  - **Several:** the candidate whose name appears first in the alert's
    English header, read in full before it is cut to the 100-character
    title (with no header, the first description line). A name matches
    whole and ignoring case, never as part of a longer word or number: "36
    St" does not match "136 St". Where two candidates' names match at the
    same place ("116 St" and "116 St-Columbia University"), the longer one
    wins. If the first name matched belongs to candidates more than 200m
    apart, the alert gets no point. Names that appear only in the
    description are never used.
  - **None, or none named in the header:** no point. The alert is stored and
    appears in the Feed tab only.
- The point is used on the map's subway-alert layer, not among the incident
  pins: see [mta-alert-layer](./mta-alert-layer.md).
- If the stops archive is unavailable, the alert feed still ingests and every
  alert that round has no point. An alert that already has one keeps it
  until a round with the archive updates it.
- The safe source label `MTA` appears on the feed card, map popup and detail
  header. The raw source value is not sent to the browser.

**Saving.**
- Records are saved by `externalId`: a new one is created, an existing one has
  its current source fields updated. Running the same round twice creates no
  duplicates.
- `createdAt` is the time the source reports for the event, not the time of
  ingestion, so the Feed's "x ago" label reflects the real event. 311 times
  are read as New York local time whatever the worker's own time zone. 311 data
  arrives with a delay of up to about a day, so those cards read as hours old.
- An incident's coordinates are indexed only when both are present. An
  incident without coordinates is still saved for the feed, but is not
  indexed for map or nearby lookup. If indexing fails the incident is still
  saved and the failure is logged.
- One record failing to save is logged and skipped; the rest of the round
  still saves.
- Only newly created NWS and 311 incidents are passed to the nearby push
  ([nearby-incident-push](../alerts/nearby-incident-push.md)). MTA alerts are
  feed/map content only and never trigger a push. Updated incidents never are.
  A push failure is logged, and the round's incidents stay saved.

## Examples
| State / input | Behavior |
|---|---|
| NWS returns a Severe "Flood Warning" for Sullivan County | One `SEVERE_WEATHER` / `HIGH` incident, pinned in Sullivan County, appears in the Feed |
| The same alert on the next poll | No second incident; row unchanged |
| An alert from an earlier poll is no longer active | Its incident becomes `RESOLVED` and leaves the Feed |
| An NWS alert with no polygon and no resolvable zones | Skipped |
| 311 request "Noise - Residential" | Ignored |
| 311 request "Traffic Signal Condition" with coordinates | A `TRAFFIC_HAZARD` / `LOW` incident, `createdAt` = the 311 creation time |
| 311 request of an allowed type without coordinates | Skipped |
| The 311 service times out | Logged; NWS still ingests; next round retries |
| 311 returns exactly 500 rows | Only those 500 are processed; older ones are picked up only if still within 48 hours of a later round |
| MTA alert for one known subway stop, during its active period | One `TRAFFIC_HAZARD` / `LOW` incident with the stop's coordinates and an `MTA` label |
| MTA alert affecting multiple stops, header "Uptown [D][N][R] trains are running local from 36 St to Atlantic Av-Barclays Ctr" | Point and address at 36 St, the candidate named first |
| MTA alert affecting stops 59 St-Columbus Circle and 72 St, header "uptown [C] skips 72 St" | Point at 72 St; 59 St-Columbus Circle isn't named |
| MTA alert whose header names "136 St", with candidates "36 St" and "136 St" | Point at 136 St; "36 St" does not match inside it |
| MTA alert affecting multiple stops whose header names none of them ("[4] runs every 16 minutes") | Feed only; no point |
| MTA alert whose header names a station that isn't among its candidates | That name is ignored |
| MTA alert whose only named station appears in its description ("take the [A] to W 4 St-Wash Sq") | Feed only; no point |
| MTA alert whose first named station is "Canal St", with two candidate Canal St stations 600m apart | Feed only; no point |
| MTA bus, LIRR or Metro-North alert | Feed only; its stops are not in the subway list |
| MTA alert disappears from a successfully fetched feed | Its incident becomes `RESOLVED` |
| MTA stops archive is unavailable | A new alert is ingested for the feed without a point; an existing alert keeps the one it has |
| MTA updates an existing entity | The existing incident's text is refreshed; no duplicate is created and no push is sent |
| An open "Damaged Tree" incident created 48 hours and 1 second ago | Set to `RESOLVED` on the next round and leaves the Feed |
| An open 311 incident created 47 hours and 59 minutes ago, still open on 311 | Stays `ACTIVE` |
| A 311 incident that was already `RESOLVED` before it turned 48 hours old | Unchanged; its `resolvedAt` keeps its original time |
| A resident report or NWS alert older than 48 hours that is still open | Unchanged by this step (expiry and NWS resolution own those) |
| The 311 service times out in a round | Aging out still runs; open 311 incidents older than 48 hours are resolved |
| 311 returns a request whose own time is just past 48 hours (New York's repeated hour when daylight saving ends) | Saved and kept `ACTIVE` that round; it ages out once 311 stops returning it |

## Verify
- `pnpm vitest run tests/integration/public-feed-ingestion.test.ts` covers
  the parsing, mapping, de-duplication and failure cases against fixture
  responses (no network), including aging out at 48 hours minus and plus one
  second, leaving other sources and already-resolved rows alone, and aging out
  in a round whose 311 request fails.
- `pnpm vitest run tests/unit/mta-ingestion.test.ts` covers the GTFS-Realtime
  alert parser, active-period boundaries, stop-coordinate mapping, the
  feed-only fallback, and choosing among several stations: first named
  wins, whole-name matching, the longer name at one place, header only,
  candidates 200m apart, and no point when none is named.
- Production, after a deploy: once the next scheduled worker run has
  finished, no open `nyc311` incident is older than 48 hours, and the Feed
  shows no "Live" 311 card older than two days.
- Manual: `pnpm dev`, wait one round, open `/incident_feed` and confirm cards
  with `source` `nyc311` (check with `pnpm prisma studio` or the incident
  detail page) and `MTA` labels appear. With the map's subway-alert layer on,
  an MTA alert that names one of its stations in its header has a pin at
  that station, its feed card shows the station as its address, and a
  line-wide alert ("[4] runs every 16 minutes") has none. Restart the worker
  and confirm the count does not grow.

## Constraints & decisions
- NWS, NYC 311 and MTA's GTFS-Realtime feeds need no API key. NYC's fire and
  police dispatch datasets are updated too rarely to be a live feed, so they
  are not used.
- 311 is an allow-list, not a block-list: most 311 traffic is noise, parking
  and similar, and would bury real events in a 50-item feed.
- Every 311 incident is `LOW`: these are citizen reports, not verified
  emergencies, and `verifiedAt` stays empty.
- Polling rather than push: these feeds do not offer a worker push hook. Five
  minutes keeps the alerts current without needing a persistent stream.
- MTA service alerts are operational transit notices, not verified
  emergencies. They stay `LOW` and do not send nearby push notifications.
- **311 incidents age out at the edge of the request window.** The worker
  asks only for requests from the last 48 hours, so it never learns that an
  older one was closed. Without aging out, a request still open at 48 hours
  stays `ACTIVE` in SafeWatch forever. NWS can resolve whatever its feed stops
  listing, because that feed lists every active alert; a 311 request leaving
  the window says nothing about whether the city closed it, so the cutoff is
  age, not absence. The cost is that a request the city still has open after
  two days leaves the Feed. Asking 311 about each aged-out request by id
  would keep those accurate, at the price of extra calls every round.
- **The window is 48 hours** so the Feed reads as current: a two-day-old
  complaint is rarely still news to someone nearby. 311 data arrives up to
  about a day late, so a request is typically live in SafeWatch for about a
  day before it ages out. It also keeps each round well under the 500-row
  limit.
- The cutoff uses the same 48 hours, the same round time and the same
  `createdAt` as the request window, so a request is either fetched and kept
  current or aged out, never both, and an aged-out request is never fetched
  again to reopen it. 311 is queried in New York local time, which repeats an
  hour when daylight saving ends, so a round never ages out a request it just
  fetched.
- **An MTA alert is pinned at the station its header names first, among its
  own affected stations.** The feed already lists the stations an alert
  affects, often a whole stretch of line; the header says which one it is
  about. Matching only the alert's own stations makes a name that several
  stations share ("125 St") unambiguous without a geocoder, and the header
  rather than the description, because descriptions name the stations to
  use instead ("take the [A] to W 4 St"). The middle of the stretch is never
  used: it can fall between stations or in the river, and a wrong point on a
  safety map is worse than none.
- Names match exactly, so a header that abbreviates a station ("59 St-Columbus
  Cir" for "59 St-Columbus Circle") doesn't match it, and the alert may stay
  feed-only. A list of the feed's abbreviations would recover these; no spec
  yet.
- NWS is queried for the whole state, so alerts far from New York City (for
  example the Adirondacks) appear in the Feed; the Feed has no region filter
  yet. NWS alerts are zone-based and rarely carry a polygon, so the pin is the
  middle of the affected area, not a precise point.

## Out of scope
- Live dispatch audio (`apps/worker/src/scanner.ts`): not built yet.
- Other cities or sources: only New York City.
- Reverse-geocoding NWS alerts that have no address.
- Points for MTA bus, LIRR and Metro-North alerts: their text names streets
  and stops that aren't in the subway list. No spec yet.
- Reading a location out of free text with a geocoder or a language model:
  no spec. The station match above uses only the feed's own data.
- Asking 311 for the current status of requests older than 48 hours.
- Filtering the feed by source: the Feed filters by category only, see
  [incident-feed.md](incident-feed.md).
