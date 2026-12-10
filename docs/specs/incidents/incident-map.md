---
type: feature
---
# The home page plots incidents and nearby emergency services on a street map

## Why
The incident feed tells a user what is happening but not where. A map shows
incidents and emergency services across New York City.
The map adds to the lists and does not replace them: map information is also
available as text, so a user who can't see the map or can't use a pointer
doesn't lose anything.

## Where it lives
- `apps/web/app/page.tsx`: reads the incidents and the saved location,
  inside a Suspense boundary and a section error boundary
- `apps/web/app/_components/map-screen.tsx`: the full-bleed frame, the
  screen-reader heading and summary, the skip link, and the layer that
  floats the location bar and sign-out over the map
- `apps/web/app/_components/incident-map-fullscreen.tsx`: client boundary
  that loads the map only in the browser, with a placeholder that fills the
  frame
- `apps/web/app/_components/section-error-boundary.tsx`: the retry card when
  the read fails
- `apps/web/app/error.tsx`: whole-page fallback when the page itself can't
  render
- `apps/web/app/_components/incident-map-leaflet.tsx`: the react-leaflet map,
  pins, popups and keyboard handling
- `apps/web/app/_components/incident-map-model.ts`: pure helpers for the
  severity styles, pin names, labels and initial view
- `packages/services/src/openstreetmap.ts`: bounded OpenStreetMap facility
  query and response parsing for New York City
- `packages/services/src/data/nyc-safety-facilities.json`: the demo fixture
  used when no Overpass endpoint is configured
- `apps/web/app/api/v1/safety-facilities/nearby/route.ts`: authenticated
  facility lookup for New York City
- `apps/web/app/globals.css`: pin, focus-ring and popup styles
- `docs/specs/incidents/incident-pin.md`: the pin itself, its colors, its
  category glyphs and its severity badge
- `packages/domain/src/queries/incidents.ts`: `listRecentIncidents` returns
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
  `status`, `severity`, `category`, `address`, `latitude`, `longitude` and
  `createdAt`. `description` is not among them: it is the one field a popup
  deliberately leaves to the detail page.

**The screen**
- The map is the home screen. It fills the viewport, behind a floating
  layer that holds the location bar, sign-out, the map controls, the
  facility key and its switch. There is no page scroll and no feed on this
  screen; the feed lives in the Feed tab.
- Because the map is a picture, the screen carries a screen-reader-only
  heading ("Active incidents map") and a summary naming how many incidents
  are pinned and how the keyboard moves the map. Both are rendered on the
  server, so they are announced without waiting for Leaflet.
- The first Tab reaches "Skip map to the incident list", which goes to
  `/incident_feed` — the text alternative for everything the map shows.

**Loading, empty and error**
- While the incidents load, a frame the size of the map shows "Loading
  incidents…" as a screen-reader status, so nothing shifts when they arrive.
- With no active incidents the map still renders, centered on the city, and
  the summary says there are none.
- If the read fails (for example, the database is stopped), the map area is
  replaced by a card: "Couldn't load the incident map", with a "Try again"
  button that re-reads it. The card shows no raw error text.
- If the page itself can't render (for example, the session lookup fails),
  a whole-page "SafeWatch couldn't load" card with "Try again" replaces it.

**Rendering**
- Leaflet needs a browser, so the map loads only on the client. While it
  loads, a box filling the frame says "Loading map…". The heading, summary
  and skip link are rendered on the server and don't wait for the map.
- There is one layout. The map always fills its frame, always uses its own
  controls, and the page-column variant it once shared code with has been
  deleted.
- The map's own zoom and locate controls replace Leaflet's, in the app's
  navy, down the right-hand side. The facility switch and key sit in the
  bottom-left corner. Both clear the nav dock.
- Under 768px the frame is the phone column. From 768px it fills the
  viewport to the right of the nav rail, and the facility stack and
  attribution drop to the bottom edge, with no dock to clear; see "The page
  shell" in [design-system](../design-system.md).
- Tiles come from OpenStreetMap, and the map shows the OpenStreetMap
  attribution.
- Scrolling with the mouse wheel over the map scrolls the page; it doesn't
  zoom the map, so the page can't trap the scroll. Zoom uses the zoom
  buttons, `+`/`-` or a pinch.
- Before facility results arrive, with one or more incidents, the map fits
  their pins with padding and zooms in no further than level 15. With no
  incidents, it starts centered on New York City (40.7128, −74.006) at zoom
  11, and the summary says there are no active incidents. A saved location
  takes precedence over both and decides the opening view: see
  [location-on-map](../location/location-on-map.md).
- Facility pins are off until the user turns them on (see
  [nearby-emergency-services](../location/nearby-emergency-services.md)).
- When the facility lookup succeeds with results, the map refits the
  returned facility pins, zooming in no further than level 15. A failed
  lookup or an empty result leaves the incident view available.
- If a map tile fails to load, a status message in the bottom-left says so
  and points the user to the Feed tab. The message area is on the page from
  the start, so screen readers announce the message when it appears.

**Pins**
- An incident pin is a circle colored by severity, carrying its category's
  glyph on its face and the severity's letter on a small badge. The pin's
  own design, its colors, its glyph table and its accessible name are
  [incident-pin](./incident-pin.md); this spec covers only how pins behave on
  the map.
- Each pin is a button whose accessible name is
  "<Severity> severity: <title>", for example
  "Critical severity: Building fire". The glyph and the badge are hidden from
  assistive technology so the name isn't read twice.
- Pins are added in feed order, so pressing Tab moves through the pins in
  the same order as the list.
- Emergency-service pins follow incident pins in keyboard order and use a
  distinct letter and color for each facility type. Their accessible names
  include the facility type and name when available.
- On the full-screen map the facility layer's switch is a horizontal pill of
  the three letters, in the bottom-left corner above the nav. It carries
  `aria-pressed`, and a border marks it when the layer is on.
- The facility key sits directly above that pill: a white card naming each
  type's letter, color and name, plus the sample-mode warning (see
  [nearby-emergency-services](../location/nearby-emergency-services.md)). It
  opens whenever the layer is switched on, and its close button dismisses it
  until the layer is next switched on. It is sized to its content and
  anchored to the corner, so it never covers the middle of the map.

**Popup**
- Activating a pin opens a compact card, 240 to 280px wide, on a near-white
  ground with its own hairline border and a round close button in the corner.
  Incident and facility popups share this shape, so a popup is read the same
  way whichever pin opened it.
- An incident popup is, in order: a square tile carrying the same category
  glyph the pin does, beside the category in plain words ("Severe weather",
  not `SEVERE_WEATHER`) as an eyebrow; the title as its heading; one line of
  small print giving the status and when it was reported; the address in a
  tinted row behind a map-pin mark; then a footer rule, with the severity on
  a tinted pill at the left and "Full report" at the right.
- The status is the incident's own, in plain words ("Investigating", not
  `INVESTIGATING`). A popup only ever appears for an incident in the feed, so
  in practice it reads "Active" or "Investigating".
- The reported time is relative while it is recent and a date once it is not:
  "just now" under a minute, "N min ago" under an hour, "N hrs ago" under a
  day, then a short date ("Mar 4"). It is wrapped in a `<time>` element
  carrying the exact timestamp, so the precise value is available even though
  the text is approximate. It is computed from the browser clock when the
  popup renders and is not updated while the popup stays open.
- The address row is omitted when the incident has no address, and also
  when the title already contains it. Ingested titles often end in the very
  cross street the address repeats, and printing the place twice in a
  four-line popup is noise. The comparison ignores case and punctuation and
  the borough the address appends; a fragment under five characters is not
  treated as a match, because short ones match by accident.
- "Full report" carries an arrow mark and is the popup's only action. It is
  not underlined until hovered, which is a known deviation: inside a card
  this small the footer rule and the arrow are what mark it as the action,
  and a permanent underline read as a second rule.
- "Full report" opens that incident's detail page in the Feed tab
  (`/incident_feed/<id>`), which carries its description and its timeline of
  updates. It is a normal link, so it can be opened in a new tab.
- When the popup opens, focus moves to its title. When the popup closes and
  focus was inside it (or nowhere), focus goes back to the pin that opened
  it.
- A facility popup takes the same shape with the parts it has: a tile
  carrying the facility type's letter rather than a glyph, the facility's
  name as its heading, its type on the small-print line, and the address row.
  A facility with no address shows the row reading "Address unavailable",
  rather than dropping it, because a facility popup without an address row
  would otherwise read as an incident popup.
- A facility popup's footer holds "Directions" alone, at the right. It opens
  Google Maps in a new tab with the facility coordinates as the destination
  and, when the user saved a location, that location as the origin. Its
  visible text is short, so its accessible name is the full
  "Get directions (opens Google Maps in a new tab)".

**Keyboard**

| Key | Where focus is | What happens |
|---|---|---|
| Tab | before the map | Moves to "Skip map to the incident list" (hidden until focused) |
| Enter | skip link | Opens `/incident_feed`, the text alternative, skipping every pin |
| Tab | skip link | Moves to the map, which shows a focus ring |
| Arrow keys | map | Pan the map |
| `+` / `-` | map | Zoom in or out |
| Tab | map | Moves through incident pins in feed order, then facility pins by distance, then zoom buttons and attribution |
| Enter or Space | P/F/E pill | Switches the facility layer, and reopens the key |
| Enter or Space | pin | Opens the popup and moves focus to its title (Enter on an open pin closes it) |
| Tab / Shift+Tab | inside popup | Move between its action link and "Close popup" |
| Escape | pin or inside popup | Closes the popup; focus goes back to the pin |
| Enter | "Full report" | Opens that incident's detail page, with its timeline |

Every focusable part of the map shows a visible focus ring. Leaflet's own
link styles and focus handling are not relied on for this.

## Examples

| State / input | Behavior |
|---|---|
| Three active incidents: CRITICAL, HIGH and LOW | Three incident pins in feed order, their category glyphs on red, orange and blue circles with "C", "H" and "L" badges; the view fits all three |
| City facilities are returned | Facility pins appear with separate type letters; the view fits the facilities |
| Facility layer switched on | The pill reads as pressed and the key opens above it; switching the layer off removes both |
| Key closed, layer left on | The key goes; the pins, the pill and the warning on the pins stay |
| One active incident | One pin; the view zooms to level 15, not closer |
| No active incidents | Map centered on NYC at zoom 11; summary says no active incidents are shown |
| Any incidents, and a saved location | The map opens on the saved location, not on the incident fit |
| An incident is `RESOLVED` | It isn't in the feed, so it has no pin |
| Tab to a pin, press Space | Popup opens; screen reader says the title heading |
| An ACTIVE incident reported 20 minutes ago | Its popup's small print reads "Active · Reported 20 min ago" |
| An INVESTIGATING incident reported three days ago | "Investigating · Reported <short date>" |
| An incident reported seconds ago | "Reported just now" |
| A facility with no address | Its popup still shows the address row, reading "Address unavailable" |
| Press Escape in the popup | Popup closes; focus is back on the same pin |
| Activate "Full report" | Opens `/incident_feed/<id>` with that incident's description and timeline |
| Title "Assault in progress - Roosevelt Ave & Main St", address "Roosevelt Ave & Main St, QUEENS" | The popup shows the place once: no address line |
| Title "Damaged Tree — Branch Has Fallen", address "480 EAST 141 STREET" | Both lines show |
| Incident with no address | No address line |
| Tile server unreachable | Status message: tiles couldn't load and the list below has the same information |
| JavaScript still loading | "Loading map…" placeholder; heading, key and skip link are already there |
| Incidents still loading (Slow 4G) | A frame the size of the map, announcing "Loading incidents…" |
| Database stopped after sign-in | "Couldn't load the incident map" card with "Try again" |
| "Try again" after the database is back | The map loads |
| Tab from the top of the page | "Skip map to the incident list" appears; Enter goes to `/incident_feed` |

## Verify
- `pnpm vitest run tests/unit/incident-map-model.test.ts`: severity and
  facility styles (distinct colors and letters, 4.5:1 contrast with white),
  pin names, category labels, directions URLs, initial view, and the popup's
  address de-duplication. The pin's own drills are in
  [incident-pin](./incident-pin.md).
- The popup's status wording and its reported-time wording have no unit test:
  both are local helpers in the Leaflet component, which the unit tests
  cannot import. The manual drill below covers them.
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
  - Open a popup on a freshly seeded incident and one seeded days ago:
    confirm the first reads "Reported just now" or "N min ago" and the second
    a short date, and that both name the status in plain words.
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
- The Feed tab is the text alternative for the map, reached by the skip
  link. Information shown only on the map would break that, so a popup shows
  only data a feed card also shows: its address, category, severity and
  reported time. Status is the one field a popup carries that a feed card
  does not print, and the detail page the popup links to carries it, so the
  text alternative is still complete one link away. A field that appears
  nowhere but the map would break this rule.
- The map is a fixed, full-viewport layer rather than a child of the page
  column, because the app shell's padding lives on `<body>`. Fixed
  positioning escapes it without this screen hardcoding the shell's values;
  `left-1/2` with `max-w-phone` keeps it in the phone column on a desktop.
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
- The "Community report" label on a resident report's popup: see
  [community-report-label](./community-report-label.md).
- The pin's own design: its severity colors, its category glyphs, its
  severity badge and its hit area are [incident-pin](./incident-pin.md).
- A distance in the popup. The detail page measures one incident against the
  device position (see
  [distance-to-incident](../location/distance-to-incident.md)); doing it for
  every pin on the map has no spec.
- The user's own location pin, and the recentre when a location is saved:
  see [location-on-map](../location/location-on-map.md).
- Live pin updates (pg_notify/SSE): no spec yet. Pins reflect the page load.
- Clustering dense pins, and drawing a search radius: no spec yet.
- Reduced-motion and forced-colors tuning for map animations and pin
  colors: no spec yet.
- The feed cards themselves (layout, severity badge colors): no spec yet.
