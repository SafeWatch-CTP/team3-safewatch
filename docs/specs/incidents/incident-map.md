---
type: feature
---
# The home page plots incidents and nearby emergency services on a street map

## Why
The incident feed tells a user what is happening but not where. A map shows
incidents and emergency services across Manhattan.
The map adds to the lists and does not replace them: map information is also
available as text, so a user who can't see the map or can't use a pointer
doesn't lose anything.

## Where it lives
- `apps/web/app/page.tsx`: places the map and feed after the location
  picker, inside a Suspense boundary and a section error boundary
- `apps/web/app/_components/incident-feed.tsx`: reads the incidents once for
  the map and the feed, renders the feed cards (each with an anchor id), and
  holds the loading skeleton
- `apps/web/app/_components/section-error-boundary.tsx`: the retry card when
  the read fails
- `apps/web/app/_components/refresh-button.tsx`: the empty state's
  "Check again" action
- `apps/web/app/error.tsx`: whole-page fallback when the page itself can't
  render
- `apps/web/app/_components/incident-map-section.tsx`: server-rendered
  heading, summary, severity key and skip link
- `apps/web/app/_components/incident-map.tsx`: client boundary that loads
  the map only in the browser
- `apps/web/app/_components/incident-map-leaflet.tsx`: the react-leaflet map,
  pins, popups and keyboard handling
- `apps/web/app/_components/incident-map-model.ts`: pure helpers for the
  severity styles, pin names, labels and initial view
- `packages/services/src/openstreetmap.ts`: bounded OpenStreetMap facility
  query and response parsing for Manhattan
- `apps/web/app/api/v1/safety-facilities/nearby/route.ts`: authenticated
  facility lookup for Manhattan
- `apps/web/app/globals.css`: pin, focus-ring and popup styles
- `packages/domain/src/queries/incidents.ts`: `listActiveIncidents` returns
  `latitude` and `longitude` on each item
- `docs/specs/location/nearby-emergency-services.md`: facility lookup,
  privacy and directions behavior

## Behavior
**Data**
- Incident pins show exactly the incidents in the feed: the same
  `listActiveIncidents()` call, the same items, in the same order. Each item
  has `latitude` and `longitude`. Nearby emergency services are a separate
  map layer described in
  [nearby-emergency-services](../location/nearby-emergency-services.md).
- The page sends the client only the fields the map uses: `id`, `title`,
  `severity`, `category`, `address`, `latitude` and `longitude`.

**Loading, empty and error**
- The map and the feed load together behind one Suspense boundary. While the
  incidents load, a skeleton the size of the map and three feed cards shows,
  with a screen-reader status "Loading incidents…". The header and the
  location picker render without waiting for it.
- With no active incidents, the feed says "No active incidents right now"
  and offers "Check again", which re-reads the feed. The button reads
  "Checking…" and is disabled while the read runs.
- If the read fails (for example, the database is stopped), only the map and
  feed area is replaced by a card: "Couldn't load the incident feed", with a
  "Try again" button that re-reads it. The location picker stays usable. The
  card shows no raw error text.
- If the page itself can't render (for example, the session lookup fails),
  a whole-page "SafeWatch couldn't load" card with "Try again" replaces it.

**Rendering**
- Leaflet needs a browser, so the map loads only on the client. While it
  loads, a box the same size as the map says "Loading map…". The heading,
  summary, severity key and skip link are rendered on the server and don't
  wait for the map.
- Below 1024px the map sits above the feed, 320px tall (384px from 768px).
  From 1024px the map is on the left (three fifths) and the feed on the
  right; see "The page shell" in [design-system](../design-system.md). The map's loading box
  and the skeleton follow the same layout, and the map's help text says "the
  incident list", not "below", so it is true at every width.
- Tiles come from OpenStreetMap, and the map shows the OpenStreetMap
  attribution.
- Scrolling with the mouse wheel over the map scrolls the page; it doesn't
  zoom the map, so the page can't trap the scroll. Zoom uses the zoom
  buttons, `+`/`-` or a pinch.
- Before facility results arrive, with one or more incidents, the map fits
  their pins with padding and zooms in no further than level 15. With no
  incidents, it starts centered on New York City (40.7128, −74.006) at zoom
  11, and the summary says there are no active incidents.
- Facility pins are off until the user turns them on (see
  [nearby-emergency-services](../location/nearby-emergency-services.md)).
- When the facility lookup succeeds with results, the map refits the
  returned facility pins, zooming in no further than level 15. A failed
  lookup or an empty result leaves the incident view available.
- If a map tile fails to load, a status message under the map says so and
  points the user to the list. The message area is on the page from the
  start, so screen readers announce the message when it appears.

**Pins**
- Each pin is a circle colored by severity, with the severity's first letter
  (C, H, M, L) printed in white. Because of the letter, severity doesn't
  depend on color alone. A visible key next to the map explains the colors
  and letters.
- Every pin color has at least 4.5:1 contrast with its white letter, and
  each pin has a white border so it stands out from the map tiles.
- Each pin is a button whose accessible name is
  "<Severity> severity: <title>", for example
  "Critical severity: Building fire". The letter is hidden from assistive
  technology so the name isn't read twice.
- Pins are added in feed order, so pressing Tab moves through the pins in
  the same order as the list.
- Emergency-service pins follow incident pins in keyboard order and use a
  distinct letter and color for each facility type. Their accessible names
  include the facility type and name when available.

**Popup**
- Activating a pin opens a popup with the title as a heading, the severity,
  the category in plain words ("Severe weather", not `SEVERE_WEATHER`), the
  address (or "Address unavailable"), and a "Show in list" link to that
  incident's home-page card. The card links to the incident detail page in
  the Feed tab (`/incident_feed/<id>`).
- When the popup opens, focus moves to its title. When the popup closes and
  focus was inside it (or nowhere), focus goes back to the pin that opened
  it.
- A facility popup shows its available name, type and address. "Get
  directions" opens Google Maps in a new tab with the facility coordinates
  as the destination and, when the user saved a location, that location as
  the origin.

**Keyboard**

| Key | Where focus is | What happens |
|---|---|---|
| Tab | before the map | Moves to "Skip map to incident list" (hidden until focused) |
| Enter | skip link | Moves focus to the feed and skips every pin |
| Tab | skip link | Moves to the map, which shows a focus ring |
| Arrow keys | map | Pan the map |
| `+` / `-` | map | Zoom in or out |
| Tab | map | Moves through incident pins in feed order, then facility pins by distance, then zoom buttons and attribution |
| Enter or Space | pin | Opens the popup and moves focus to its title (Enter on an open pin closes it) |
| Tab / Shift+Tab | inside popup | Move between its action link and "Close popup" |
| Escape | pin or inside popup | Closes the popup; focus goes back to the pin |
| Enter | "Show in list" | Moves focus to that incident's home-page card |
| Enter | Home-page incident card | Opens that incident's detail page in the Feed tab |

Every focusable part of the map shows a visible focus ring. Leaflet's own
link styles and focus handling are not relied on for this.

## Examples

| State / input | Behavior |
|---|---|
| Three active incidents: CRITICAL, HIGH and LOW | Three incident pins in feed order: red "C", orange "H", blue "L"; the view fits all three |
| Manhattan facilities are returned | Facility pins appear with separate type letters; the view fits the facilities |
| One active incident | One pin; the view zooms to level 15, not closer |
| No active incidents | Map centered on NYC at zoom 11; summary says no active incidents are shown |
| An incident is `RESOLVED` | It isn't in the feed, so it has no pin |
| Tab to a pin, press Space | Popup opens; screen reader says the title heading |
| Press Escape in the popup | Popup closes; focus is back on the same pin |
| Activate "Show in list" | The page scrolls to that card, and the card has focus |
| Select a home-page incident card | Opens `/incident_feed/<id>` with that incident's details |
| Tile server unreachable | Status message: tiles couldn't load and the incident and facility lists remain available |
| JavaScript still loading | "Loading map…" placeholder; heading, key and skip link are already there |
| Incidents still loading (Slow 4G) | Skeleton for the map and three cards; location picker already usable |
| Database stopped after sign-in | "Couldn't load the incident feed" card with "Try again"; the rest of the page still works |
| "Try again" after the database is back | The map and feed load |

## Verify
- `pnpm vitest run tests/unit/incident-map-model.test.ts`: severity and
  facility styles (distinct colors and letters, 4.5:1 contrast with white),
  pin names, category labels, directions URLs and initial view.
- `pnpm vitest run packages/services/tests/openstreetmap.test.ts
  tests/integration/nearby-emergency-services.test.ts`: provider response
  parsing, result bounds, user scoping and provider failures.
- `pnpm vitest run tests/integration/incident-list.test.ts`: feed order, and
  each item includes its coordinates.
- With `pnpm dev` running and incidents seeded, at `http://localhost:3000`:
  - **Keyboard only, mouse in a drawer:** walk the table above row by row.
    After every row, check where focus ended up.
  - **Screen reader (NVDA or VoiceOver):** Tab to a pin and confirm it's read
    as "Critical severity: <title>, button". Open it and confirm the title
    is read as a heading. Press Escape and confirm focus is back on the pin.
  - Narrow the window to about 400px: no horizontal scrolling, and the map
    still pans.
  - Block `tile.openstreetmap.org` in devtools (request blocking) and reload:
    the tile error message appears.
  - Throttle to Slow 4G and reload: the skeleton shows, not a blank area.
  - Stop the `db-server` process while signed in and reload: the feed's
    retry card appears; restart it and press "Try again".

## Constraints & decisions
- The map uses `listRecentIncidents` (city-wide, at most 50 items, newest
  first), not the nearby route. That way it works on a fresh clone without
  Upstash and matches the Feed tab. Switching to
  `/api/v1/incidents/nearby` around the user's location is a behavior change
  to this spec.
- The list is the text alternative for the map. Information shown only on
  the map would break that, so popups show only data the feed card also
  has (its address, category and severity).
- OpenStreetMap's public tile server is for light use only, under the OSMF
  tile usage policy. The tile URL is one constant, and production traffic
  needs a tile provider that permits it.
- Leaflet is browser-only, so the map is loaded with `next/dynamic` and
  `ssr: false` inside a client component. A server component can't use
  `ssr: false` itself.
- Pins use `L.divIcon` with CSS rather than Leaflet's default image marker.
  This avoids the bundler's broken default icon path, and the pin's name can
  be text inside the button.
- Leaflet only handles Escape while the map container itself has focus, and
  doesn't handle Space on pins at all. The component adds both. It doesn't
  add any other keyboard behavior or ARIA that Leaflet's own markup already
  provides.
- Pin size is set in pixels because Leaflet positions icons in pixels.
  Text sizes use rem.

## Out of scope
- Showing the user's own location as a map pin: see
  [user-location](../location/user-location.md). The saved location is used
  for nearby searches and directions but is not shown as a pin.
- Live pin updates (pg_notify/SSE): no spec yet. Pins reflect the page load.
- Clustering dense pins, and drawing a search radius: no spec yet.
- Reduced-motion and forced-colors tuning for map animations and pin
  colors: no spec yet.
- The feed cards themselves (layout, severity badge colors): no spec yet.
