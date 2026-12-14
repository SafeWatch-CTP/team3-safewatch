---
type: feature
---
# MTA subway alerts are pinned on their own map layer, which the user switches on

## Why
Most subway alerts name the station they are about ("delayed at Nevins St",
"No [4] between 149 St-Hostos and 125 St"), but without a pin a rider can't
see where the trouble is from the map. There can be over a hundred open
alerts at once, so pinning them among the other incidents would bury
resident reports and 311 requests. They get a layer of their own: off until
the user asks for it, and never taking a place among the incident pins.

## Where it lives
- `packages/domain/src/queries/incidents.ts`: `listMapTransitAlerts`, the
  open MTA incidents that have both coordinates; `listMapIncidents`, which
  leaves MTA incidents out
- `apps/web/app/api/v1/incidents/route.ts`: `GET` with `mta=1`, which adds
  the layer's list to the map's refresh read
- `apps/web/app/_components/incident-poller.ts`: asks for the layer's list
  only while the layer is on
- `apps/web/app/_components/live-incidents.tsx`: holds the layer's list
  beside the incident pins
- `apps/web/app/_components/incident-map-leaflet.tsx`: the layer's switch
  and pins
- `apps/web/app/_components/map-screen.tsx`: the screen-reader summary's
  count
- `apps/worker/src/ingest/mta.ts`: where each alert's point comes from, see
  [public-feed-ingestion](./public-feed-ingestion.md)

## Behavior
**What the layer holds**
- The open (`ACTIVE` or `INVESTIGATING`) incidents whose `source` is `mta`
  and that have both coordinates, newest first, at most 150:
  `listMapTransitAlerts()`. How an alert gets its point is
  [public-feed-ingestion](./public-feed-ingestion.md); an alert without one
  stays in the Feed tab only.
- MTA incidents are never incident pins. `listMapIncidents()` leaves them out
  before taking its 50, so the layer never costs a resident report or a 311
  request its place.
- Each item has the same fields as an incident pin (`toMapIncident`), so
  its popup carries the `MTA` source label like any other MTA incident.

**The switch**
- The layer is off when the map opens, and it stays as the user leaves it
  for the rest of the page visit. A reload turns it off again.
- Its switch is a pill in the bottom-left stack, beside the facility pill,
  carrying a train symbol and the text "MTA". Its accessible name is
  "Subway alerts" and it carries `aria-pressed`. A border marks it when the
  layer is on, the way the facility pill is marked.
- Switching the layer on reads the list at once. Switching it off removes the
  pins straight away. Neither moves the map: subway alerts spread across the
  whole city, and fitting them would undo the user's view.

**Pins and popups**
- A layer pin is an incident pin, drawn as
  [incident-pin](./incident-pin.md) draws any `TRAFFIC_HAZARD` / `LOW`
  incident, and its popup is the incident popup, with "Full report" opening
  `/incident_feed/<id>`. Its accessible name follows the incident pin's rule.
- Layer pins come after the incident pins in Tab order, in the layer's
  order, and before facility pins.
- The user's own location pin stays above them, as it stays above every
  other pin.

**Refresh**
- While the layer is on, the map's 15-second refresh asks for it too:
  `GET /api/v1/incidents?mta=1` answers `200 { incidents, mta }`, where
  `mta` is `listMapTransitAlerts()` cut to the same fields. Without `mta=1`
  the answer is `{ incidents }` only, so a map with the layer off reads
  nothing extra. Any other value of `mta` is treated as absent.
- Layer pins follow the same refresh rules as incident pins
  ([incident-map](./incident-map.md), "Refresh"): new alerts get a pin, gone
  ones lose it, an unchanged pin keeps its element and its focus, and an
  open popup whose alert is gone closes with focus on the map.
- A failed read keeps the layer's pins on screen, as it keeps the incident
  pins. Switching the layer on when the read fails leaves the pill pressed,
  shows no pins, and tries again at the next refresh.
- The signed-out, failure and error-shape rules are the route's own
  ([incident-map](./incident-map.md)): `401 UNAUTHORIZED` signed out,
  `500 INTERNAL_ERROR` on a failed read, never cached.

**Screen-reader summary**
- With the layer on, the summary that counts the incident pins also says how
  many subway alerts are pinned, for example "12 incidents and 37 subway
  alerts are shown". It is not a live region, so turning the layer on or a
  refresh announces nothing.

## Examples

| State / input | Behavior |
|---|---|
| Map opens | Layer off; no MTA pins; the pill is not pressed |
| 120 open MTA alerts with points, 30 resident and 311 incidents with points | Layer off: 30 incident pins. Layer on: those 30 plus 120 MTA pins |
| 60 open MTA alerts with points are newer than every other incident | The 50 incident places still go to the newest non-MTA incidents |
| Pill pressed | One read with `mta=1`; MTA pins appear; the view does not move |
| Pill pressed again | MTA pins go; the next refresh reads without `mta=1` |
| An MTA alert with no point | No pin on either layer; it is in the Feed tab |
| Layer on; an alert resolves | Its pin goes within 15 seconds |
| Layer on; Tab past the last incident pin | Focus moves to the first MTA pin |
| Tab to an MTA pin | Read as "Low severity: <title>, button"; its popup shows the `MTA` label |
| Layer on, then reload | Layer off |
| `GET /api/v1/incidents?mta=1` signed in | `200 { incidents, mta }`; no MTA incident in `incidents`; no `description` in either |
| `GET /api/v1/incidents?mta=yes` | `200 { incidents }` |
| `GET /api/v1/incidents?mta=1` signed out | `401 UNAUTHORIZED` in the standard shape |
| 200 open MTA alerts with points | The layer shows the newest 150 |

## Verify
- `pnpm vitest run tests/integration/incident-list.test.ts`:
  `listMapIncidents` holds no MTA incident and still fills 50 places when
  newer MTA alerts have points; `listMapTransitAlerts` holds only open MTA
  incidents with both coordinates, newest first, at most 150.
- `pnpm vitest run tests/integration/map-incidents-route.test.ts`: `mta=1`
  adds the `mta` list, any other value doesn't, signed-out is `401`, and
  neither list carries `description`.
- `pnpm vitest run tests/unit/incident-poller.test.ts`: the poller asks with
  `mta=1` only while the layer is on, and still keeps one read at a time.
- With `pnpm dev` running and the worker through one round:
  - Open the map: no MTA pins. Press the MTA pill: subway pins appear and
    the map doesn't move. Press it again: they go.
  - **Keyboard only:** Tab through the incident pins into the MTA pins, open
    one, confirm the `MTA` label and "Full report", press Escape and land on
    the same pin.
  - **Screen reader:** the pill reads "Subway alerts, toggle button, not
    pressed", then "pressed"; the summary names the subway-alert count when
    the layer is on.
  - Network tab: with the layer off, refreshes have no `mta=1`; with it on,
    every refresh does.

## Constraints & decisions
- **A layer, not more incident pins.** MTA alerts outnumber everything else
  most of the time. Sharing the 50 places would hand most of them to
  transit notices; raising the limit would put well over a hundred pins on
  a phone screen by default. A layer the user switches on keeps the default
  map about safety reports, and keeps the subway one tap away.
- **Off at every page load, like facilities.** A remembered setting would
  need storage, and the map's default view would differ from one visit to
  the next.
- **The layer joins the refresh read rather than having its own route.** One
  read every 15 seconds stays one read, with the poller's one-at-a-time rule
  covering both lists; a second route would need its own timing.
- **150 items.** Enough for every subway alert on a heavy day, from the
  counts seen in the live feed, while keeping one refresh well under a
  hundred kilobytes.
- **No distinct pin design yet.** Layer pins look like any
  `TRAFFIC_HAZARD` / `LOW` incident, and the popup's `MTA` label says where
  they come from. A transit symbol on the pin would change
  [incident-pin](./incident-pin.md).

## Out of scope
- How an alert's point is chosen: see
  [public-feed-ingestion](./public-feed-ingestion.md).
- Bus, LIRR and Metro-North alerts on the map: they have no point, so they
  stay in the Feed tab. No spec yet.
- A transit-specific pin glyph or color: no spec yet.
- Remembering the switch between visits: no spec yet.
- Filtering the layer by line or borough: no spec yet.
- Facility pins and their key: see
  [nearby-emergency-services](../location/nearby-emergency-services.md).
