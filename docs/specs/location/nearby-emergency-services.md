---
type: feature
---
# The home map shows nearby emergency services

## Why
When a user needs help, the map should identify nearby police stations, fire
stations and emergency departments, and make it easy to open directions to
one.

## Where it lives
- `apps/web/app/_components/incident-map-leaflet.tsx`: facility markers and
  their popup actions alongside incident pins, the bottom-left key and its
  facility switch (three symbols), and the facility panel with its loading and error states
- `packages/services/src/data/nyc-safety-facilities.json`: the demo fixture
  used when no Overpass endpoint is configured
- `apps/web/app/_components/location-picker.tsx`: announces a saved location
  so the map can use it as the directions origin
- `apps/web/app/api/v1/safety-facilities/nearby/route.ts`: authenticated
  endpoint for New York City facility data
- `packages/services/src/openstreetmap.ts`: local fixture, configurable
  Overpass adapter, city bounding box and cache
- `docs/specs/location/user-location.md`: location remains user-provided and
  is never requested automatically

## Behavior
**Location and data**
- Facilities are hidden by default so they do not cover incident pins. A
  "Show on map" toggle button (with `aria-pressed`) in the facility area
  turns pins and the text list on; "Hide on map" removes both. The facility
  lookup runs the first time the toggle is turned on, not on page load, and
  its result is kept for the rest of the page visit. The incident key stays
  visible in either state.
- When shown, the map shows every police station, fire station and emergency department
  inside a fixed New York City bounding box covering all five boroughs. The
  area is defined on the server;
  the endpoint accepts no coordinates, area or user id from the client, and
  does not read the user's saved location. The facilities appear whether or
  not the user has saved a location.
- With no `SAFETY_FACILITIES_OVERPASS_URL`, the server uses the bundled NYC
  sample fixture and makes no external request. The sample is synthetic,
  labeled as demo-only, and never offers directions. It holds several of each
  type spread across the five boroughs, so the demo reads as a city rather
  than as three pins a few blocks apart. Every sample name carries "Demo", so
  a fictional station can never be mistaken for a real one on the map, in the
  list or in a popup.
- When `SAFETY_FACILITIES_OVERPASS_URL` is configured, the server queries
  that Overpass endpoint once for all matching facilities inside the city
  bounding box. There is no result limit. The server caches the
  result in memory for 24 hours so page loads do not repeat the query.
- The provider request has a 90-second timeout. A busy-provider response
  (429, 502, 503 or 504) is retried up to twice with a growing delay. Other
  provider errors and invalid responses return the standard generic server
  error.
- Facility results include coordinates, facility type, name when available
  and address when available. Facilities without a name or address remain
  usable and are identified by their type. Results are ordered by type, then
  name.
- The map shows facility pins with a key distinct from incident severity
  pins. Selecting a facility shows its available details and a "Get
  directions" link.
- When results are available, the map fits the facility pins. If the lookup
  fails, the existing incident view remains available.
- **Filtering by type.** Each row of the facility key is a toggle button
  (with `aria-pressed`) for its type: pressing it hides or shows that type's
  pins. All three types start shown. A hidden type's row is struck through
  with a faded symbol, and its symbol on the facility switch fades too, so
  the filter is visible while the key is closed. Filtering happens in the
  browser over results already loaded: it makes no request and never moves
  the map. The choice lasts for the page visit, including when the layer is
  switched off and on.
- In Overpass mode, the directions link opens Google Maps in a new tab with
  the facility coordinates as the destination. When the user saved a
  location during the current page visit it is the origin; otherwise Google Maps chooses the origin. Saved
  coordinates are sent to Google only when the user activates this link. The
  facility search sends no user data to the Overpass endpoint.
- A text list of the returned facilities accompanies the map, so facility
  names, types, addresses and directions are available without using map
  pins. The facility list and pins contain the same results.
- **There is no facility text list.** The map shows the pins, a key, the
  sample-mode warning and the layer's status only. **This is a known gap
  against the bullet above**: facility names, addresses and directions are
  reachable only by activating a pin, so a user who cannot use the map
  loses them. The page layout that once rendered the list inline has been
  deleted along with the rest of the pre-map home page, so restoring this
  means building it, not re-exposing it.
- The layer still reports itself in a small card above the key: "Loading
  emergency services…" while it loads; an alert and a "Try again" button
  when the lookup fails; "No matching facilities were found in New York
  City." when it returns nothing; "Every facility type is switched off in
  the key." when results exist but every type is hidden; and, in live mode,
  the directions-privacy note and the OpenStreetMap attribution. The card is absent while the
  layer is off.
- One status line, on the page from the first render, speaks the layer's
  state to a screen reader: loading, the failure, an empty city, every type
  switched off, or "N emergency services shown on the map". It updates
  whenever a toggle in the key changes the count; a toggle for a type with
  none nearby changes no count, and its own pressed state is what is
  spoken. The card's own text carries no live role, so nothing is read
  twice.
- "Try again" leaves with the failure it answers; pressing it moves focus to
  the status card, which now says it is loading. Closing the key moves focus
  to the facility switch. The key stays closed while the layer is on; it
  comes back the next time the layer is switched on, so with the key closed
  that takes two presses, off and then on. The key's
  close button and the popup's close disc each have a 44px press area.
- The map retains its incident pins and incident feed behavior. Facility
  lookup failure does not hide or fail the incident feed.
- The UI identifies the selected data source. In sample mode the facility
  key says "Demo data.", so the label is visible alongside the pins; every
  sample name also carries "Demo" and has no directions link, so a sample
  facility cannot be mistaken for a real destination or navigated to. Overpass
  mode attributes OpenStreetMap and warns that community-maintained data can
  be incomplete or out of date. It does not
  claim to identify the closest or safest destination beyond the returned
  results. Users facing immediate danger should contact local emergency
  services.

**Loading, empty and error**
- These states appear only while facilities are turned on.
- Facility results load independently of the incident feed. While the lookup
  is in progress, the facility area reports that it is loading.
- If the lookup succeeds with no results, the facility area says no matching
  facilities were found in New York City.
- The first load after a server start can take a minute on the public
  Overpass server while the facility area reports that it is loading; later
  loads use the cache.
- If the configured Overpass endpoint is unavailable or the request times
  out, the map and incident feed remain usable and the facility area offers
  a clear retry action. Raw provider errors are not shown to users.
- `/api/health` reports the selected source. It verifies the local fixture
  when sample mode is selected but does not contact the Overpass endpoint.
- Signed-out requests return `401`. Unexpected failures use the web error
  shape `{ error: { code, message } }`. The endpoint does not depend on
  Redis.

## Examples

| State / input | Behavior |
|---|---|
| User opens the page | No facility pins and no facility request; the toggle reads "Show on map" |
| User turns facilities on, then off | Pins and list appear, then disappear; the second time without a new request |
| Full-screen map, facilities on, sample mode | The key shows "Demo data." |
| Lookup fails | The status card shows the alert and "Try again"; the incident pins are unaffected |
| Live mode returns results | The status card carries the directions-privacy note and the OpenStreetMap attribution |
| Full-screen map, facilities on | The facility pill is pressed and the key opens above it |
| Close the key, then switch the layer off and on | The key is back: dismissing it lasts until the layer is next switched on |
| Facilities on, user presses "Police station" in the key | Police pins disappear; fire and emergency department pins stay; the map does not move and no request is made |
| Police hidden, user switches the layer off and on | Police pins stay hidden and the "Police station" row still reads as not pressed |
| Police hidden, key closed | The police symbol on the facility switch is faded |
| User hides all three types | No facility pins; the status card says every facility type is switched off in the key |
| No Overpass endpoint is configured | NYC demo fixture appears with a prominent warning and no directions |
| Overpass is configured | All city police, fire and emergency facilities appear as pins and in the text list, with no result limit |
| No Overpass endpoint, facilities on | Several demo facilities of each type appear across the five boroughs, every name carrying "Demo" |
| User has not saved a location | Facilities still appear; directions leave the origin to Google Maps |
| User selects "Get directions" in Overpass mode with a saved location | Google Maps opens with the saved coordinates as origin and the facility as destination |
| Overpass returns no matching facility | The map and feed still work; the facility area explains that no results were found |
| The configured Overpass endpoint is unavailable | The incident map/feed remain available and facility lookup can be retried |
| A signed-out client requests facilities | `401` with `{ error: { code, message } }` |

## Verify
- `pnpm --filter @project/services test` covers fixture and Overpass data,
  facility-type mapping, the city bounding box, caching and provider
  failures.
- `pnpm vitest run tests/unit/incident-map-model.test.ts
  tests/integration/nearby-emergency-services.test.ts` checks map labels and
  directions URLs, authentication, behavior with and without a saved location
  and provider failures without calling the live Overpass service.
- With `pnpm dev` running without
  `SAFETY_FACILITIES_OVERPASS_URL`, verify the NYC demo warning appears and
  sample facilities have no directions links.
- With the endpoint configured, verify each facility type appears across
  the city on the map and in the text list, with and without a saved
  location, and that activating directions opens Google Maps with the
  destination (and the saved origin when present). With the provider unavailable, verify
  the incident feed remains available and retry recovers when the provider
  responds.
- On the full-screen map with facilities on, press each key row in turn,
  by mouse and by keyboard: only that type's pins go and come back, the map
  stays still, the network tab shows no new facility request, and a screen
  reader announces each row as a pressed or not-pressed toggle.
- Keyboard-only and screen-reader passes cover facility markers, popups,
  text-list links and the location guidance.

## Constraints & decisions
- The type filter lives in the key, not in a separate control: the key
  already names each type beside its symbol, so making its rows the toggles
  adds no new surface to the corner of the map. Hiding filters pins only;
  the lookup still fetches every type, so changing the filter is instant
  and works offline once loaded.
- The facility search is not personalized: it uses a server-defined area and
  no user data. Device location continues to require a user action; no new
  background tracking or automatic permission prompt is introduced.
- The local fixture is synthetic and must never be treated as real emergency
  destinations. The UI disables directions for this source, and each entry is
  named "Demo …" rather than after a real precinct or hospital. Realistic
  names were considered, to make the demo look less like placeholder data,
  and dropped: this is an emergency app, and a fake station that reads as
  real is the one mistake here that could send someone to the wrong place.
- The served area is the five boroughs rather than Manhattan alone. The
  contract that matters is that the area is bounded and server-defined, not
  which area it is; a city-wide box matches a city-wide incident feed. A
  wider box means a larger Overpass response, which the 24-hour cache
  absorbs.
- OpenStreetMap is community-maintained and its public data is not guaranteed
  complete or current. The UI provides attribution and communicates this
  limitation.
- The saved origin and selected destination are sent to Google Maps only
  after the user activates directions.
- Facility records are cached in server memory for 24 hours and are not
  persisted by SafeWatch.
- The search covers the whole city bounding box with no result limit;
  the area is small enough that one cached query is cheaper than per-user
  searches, at the cost of a larger map and list.

## Out of scope
- Calling emergency services or dispatching responders; the existing SOS
  behavior is described in [trigger-sos](../alerts/trigger-sos.md).
- Turn-by-turn navigation inside SafeWatch; Google Maps provides the route.
- Showing the user's location as a map pin; the existing
  [user-location](./user-location.md) spec describes how the location is
  saved, not how it is plotted.
- Guaranteed facility verification, live operating status or opening hours;
  OpenStreetMap data does not provide a reliable source of truth for these.
