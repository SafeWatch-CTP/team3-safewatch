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
  created.
- `apps/worker/src/index.ts`: starts the polling loop alongside the job queue.
- `apps/worker/src/once.ts`: runs one round of ingest and one of summaries,
  then exits. The entrypoint a scheduled job uses, where a process that never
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
- Requests service requests created in the last 72 hours, newest first, up to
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
  An alert is placed on the map only when exactly one distinct affected stop
  id resolves to a stop and coordinates. Other alerts are still stored and
  appear in the feed with no map pin. If the stops archive is unavailable, the
  alert feed still ingests and those alerts are feed-only.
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
| 311 returns exactly 500 rows | Only those 500 are processed; older ones are picked up only if still within 72 hours of a later round |
| MTA alert for one known subway stop, during its active period | One `TRAFFIC_HAZARD` / `LOW` incident with the stop's coordinates and an `MTA` label |
| MTA alert affecting multiple stops | One feed incident with no map pin; no arbitrary point is chosen |
| MTA alert disappears from a successfully fetched feed | Its incident becomes `RESOLVED` |
| MTA stops archive is unavailable | The alert is still ingested for the feed without coordinates |
| MTA updates an existing entity | The existing incident's text is refreshed; no duplicate is created and no push is sent |

## Verify
- `pnpm vitest run tests/integration/public-feed-ingestion.test.ts` covers
  the parsing, mapping, de-duplication and failure cases against fixture
  responses (no network).
- `pnpm vitest run tests/unit/mta-ingestion.test.ts` covers the GTFS-Realtime
  alert parser, active-period boundaries, stop-coordinate mapping and the
  feed-only fallback.
- Manual: `pnpm dev`, wait one round, open `/incident_feed` and confirm cards
  with `source` `nyc311` (check with `pnpm prisma studio` or the incident
  detail page) and `MTA` labels appear; a stop-specific MTA alert also has a
  map pin, while a route-wide MTA alert has no pin. Restart the worker and
  confirm the count does not grow.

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
- NWS is queried for the whole state, so alerts far from New York City (for
  example the Adirondacks) appear in the Feed; the Feed has no region filter
  yet. NWS alerts are zone-based and rarely carry a polygon, so the pin is the
  middle of the affected area, not a precise point.

## Out of scope
- Live dispatch audio (`apps/worker/src/scanner.ts`): not built yet.
- Other cities or sources: only New York City.
- Reverse-geocoding NWS alerts that have no address.
- Filtering the feed by source: the Feed filters by category only, see
  [incident-feed.md](incident-feed.md).
