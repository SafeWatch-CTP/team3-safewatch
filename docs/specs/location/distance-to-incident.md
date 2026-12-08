---
type: feature
---
# The incident detail page tells a user how far away the incident is

## Why
"Shooting on Roosevelt Ave" means one thing three blocks away and another
thing across the city. The detail page already names the street, but a street
name is only useful to someone who knows the area. One line saying how far the
incident is from where the user is standing answers the question the address
is standing in for, without the user having to read a map.

## Where it lives
- `apps/web/app/incident_feed/distance-tile.tsx`: the tile and the one-shot
  position request
- `apps/web/app/incident_feed/distance.ts`: `milesBetween` and
  `distanceLabel`, kept pure so the unit tests need no browser
- `apps/web/app/incident_feed/[id]/page.tsx`: renders it beside the reported
  time, passing the incident's coordinates
- `packages/domain/src/queries/incidents.ts`: `getIncidentDetail` selects
  `latitude` and `longitude` so the page has something to measure from
- `docs/specs/incidents/incident-feed.md`: the detail page the tile sits on
- `docs/specs/location/user-location.md`: the saved location and the device
  request this tile deliberately does not use

## Behavior

**What it shows**
- The tile is one of a pair on the detail page, beside "Reported". It shows a
  crosshair mark, one line of text, and the caption "Distance".
- With a position and an incident that has coordinates, the line is the
  straight-line distance in miles: "0.4 mi away". Under a tenth of a mile it
  reads "<0.1 mi away". Under ten miles it carries one decimal. At ten miles
  and above it is whole miles: "12 mi away".
- The distance is as-the-crow-flies between the two points, not a travel
  distance, and makes no claim about how long it takes to get there.

**Asking for the position**
- The tile asks the browser for the device position once, when it mounts. It
  does not ask again on a pan, a scroll, a refresh of the feed, or a re-render.
- The request accepts a position the browser already has if it is under a
  minute old, and gives up after 8 seconds.
- While the request is outstanding the line reads "Locating…".
- Nothing is sent anywhere. The position is used in the browser to compute one
  number and is never written to the server, never saved, and never logged.

**When there is no distance to show**
- If the incident has no coordinates, the line reads "Not available" and the
  browser is never asked for a position at all. A user reading an incident
  with no location is not prompted for theirs.
- If the browser has no geolocation support, the line reads "Location off".
- If the user denies the request, or it times out, or it fails for any other
  reason, the line reads "Location off". The tile stays on the page in that
  state rather than disappearing, so the layout does not move and the user can
  see why there is no number.
- If the user neither allows nor denies the prompt, the line stays
  "Locating…". Browsers do not count the time a permission prompt is open
  against the request's timeout, so there is nothing to time out against; the
  rest of the page is fully usable meanwhile.
- A position that arrives after the user has navigated away is dropped.

## Examples

| State / input | Behavior |
|---|---|
| Incident 0.4 mi away, user allows the request | "0.4 mi away" under the caption "Distance" |
| Incident 60 m away | "<0.1 mi away" |
| Incident 12.3 mi away | "12 mi away", no decimal |
| Incident 9.8 mi away | "9.8 mi away", one decimal |
| The page opens and the prompt is still up | "Locating…"; the rest of the page is readable and the back link works |
| User denies the location request | "Location off"; the tile keeps its place in the pair |
| The request times out after 8 seconds | "Location off" |
| User leaves the prompt open and never answers | "Locating…" stays; nothing breaks and nothing is sent |
| A browser with no geolocation API | "Location off"; no prompt |
| An incident with a street address but no coordinates | "Not available"; no prompt is raised at all |
| User allowed it a moment ago on another incident | The browser may answer from its own cache if the fix is under a minute old |
| User navigates away before the position arrives | The result is dropped; no state update, no error |
| The user has a saved location in their profile | It is not used; the tile measures from the device, or shows nothing |

## Verify
- `pnpm vitest run tests/unit/distance-tile.test.ts`: the distance maths
  against known point pairs, and the wording at each boundary (under 0.1, one
  decimal under 10, whole miles at 10 and above).
- With `pnpm dev` running and incidents seeded, at
  `http://localhost:3000/incident_feed`, open an incident:
  - Allow the location request and confirm a plausible mileage for a seeded
    NYC incident.
  - In the browser's site settings, block location, reload: "Location off",
    and the tile still occupies its half of the pair.
  - In DevTools, set location to "unavailable" and reload: "Location off".
  - In the Network panel, confirm no request carries a coordinate while the
    tile resolves.
  - Open an incident with null coordinates (edit one in the database) and
    confirm "Not available" and that no permission prompt appears.
  - **Keyboard only:** Tab through the detail page and confirm the tile is
    read as text and is not a stop, since it is not interactive.
  - **Screen reader:** confirm the crosshair mark is not announced and the
    line is read with its "Distance" caption.

## Constraints & decisions
- The tile asks the device rather than reading the user's saved location. The
  saved location is where a user lives or works; "how far is this from me
  right now" is a different question, and answering it from a stale saved
  point would be confidently wrong. The cost is a second permission prompt in
  the app, and that the tile shows nothing for a user who declines.
- It calls `navigator.geolocation` directly rather than going through
  `getDeviceLocation` in `apps/web/app/_components/device-location.ts`. That
  is a known duplication: the shared helper exists for the location bar and
  carries rules this tile does not want, in particular the accuracy gate that
  refuses to use a fix coarser than 100m without asking
  (see [user-location](./user-location.md)). A coarse fix is fine for "about
  a mile away" and useless for "this is your address", so the two uses want
  different rules. Folding them together means giving the shared helper a
  mode, and is the right fix the moment a third caller appears.
- There is no accuracy gate and no accuracy disclosure here. A reading good to
  850m still supports "2.3 mi away" to the precision the tile prints. A fix so
  coarse that it changes the first decimal is possible and is not detected;
  the number is a guide, not a measurement.
- The distance is straight-line because a travel distance needs a routing
  provider, a mode of travel, and a request per incident. The straight line
  needs nothing and is never misleading about what it is, as long as the
  wording stays "away" and not "minutes".
- The position is never persisted, so no decision about retention applies to
  it and nothing has to be deleted. This is deliberately not the "save my
  location" flow.
- The tile stays mounted in its error states rather than being hidden. A pair
  of tiles that becomes one tile moves the page under the user's eyes while
  they are reading it.

## Out of scope
- Travel time or route, and anything that needs a routing provider: no spec
  yet. The "Go" link on the address card hands the problem to Google Maps
  instead: see [incident-feed](../incidents/incident-feed.md).
- A distance on the feed cards or in the map popups. Both would need a
  position for a list of incidents rather than one, and the feed is a server
  render; no spec covers it.
- Sorting or filtering the feed by distance: that is radius search, see
  [nearby-and-detail](../incidents/nearby-and-detail.md).
- Changing or reading the user's saved location: see
  [user-location](./user-location.md).
- Kilometres, or honouring the user's locale for units: the app is
  New York City only and prints miles; no spec yet.
