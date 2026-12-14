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
  floats the location bar over the map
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
- `packages/domain/src/queries/incidents.ts`: `listMapIncidents`, the 50
  newest open incidents that have both coordinates, MTA alerts aside, read by
  the page and the refresh route
- `apps/web/app/api/v1/incidents/route.ts`: `GET`, the map's refresh read
- `apps/web/app/_components/incident-map-model.ts`: `toMapIncident`, the
  fields the map receives, shared by the page and `GET`; and
  `mergeIncidents`, which keeps unchanged incidents identical across a
  refresh
- `apps/web/app/_components/live-incidents.tsx`: the client state that
  holds the pinned incidents and feeds both the map and the screen-reader
  summary
- `apps/web/app/_components/incident-poller.ts`: the refresh timing (interval,
  hidden tab, one read at a time, failures, `401`), with its browser seams
  passed in
- `docs/specs/location/nearby-emergency-services.md`: facility lookup,
  privacy and directions behavior
- `docs/specs/incidents/mta-alert-layer.md`: the subway-alert layer

## Behavior
**Data**
- Incident pins show the 50 newest open incidents that have both
  coordinates, newest first, MTA alerts aside: `listMapIncidents()`. The map
  uses the Feed tab's order, but it leaves out incidents without coordinates
  and MTA alerts first and then takes the newest 50, so the two lists can
  hold different incidents: the map can pin an older located incident that
  is past the Feed tab's first 50. A feed incident with no coordinates has no
  pin, and neither it nor an MTA alert ever takes one of the 50 places.
- Two layers sit beside the incident pins, each off until the user switches
  it on: nearby emergency services
  ([nearby-emergency-services](../location/nearby-emergency-services.md))
  and MTA subway alerts ([mta-alert-layer](./mta-alert-layer.md)).
- The page sends the client only the fields the map uses: `id`, `title`,
  `status`, `severity`, `category`, `address`, `latitude`, `longitude` and
  `createdAt`, the community-report boolean and a safe public source label.
  Raw source values and `description` are not sent; the description is the
  one field a popup deliberately leaves to the detail page.

**Refresh**
- While the map is open and the browser tab is visible, it re-reads its
  incidents every **15 seconds** with `GET /api/v1/incidents`, and updates
  the pins to match:
  - an incident that is new since the last read gets a pin;
  - an incident that is gone (resolved, expired, or past the 50 newest
    located incidents) loses its pin;
  - while the subway-alert layer is on, its pins are refreshed by the same
    read, under the same rules (see [mta-alert-layer](./mta-alert-layer.md));
  - an incident whose title, status, severity, category, address or
    position changed has its pin and popup updated in place;
  - an unchanged incident keeps the same pin element, so a pin that has
    keyboard focus keeps it through a refresh.
- A refresh never moves the map. The pan, the zoom, the user's location pin,
  the facility layer and its key all stay as they are. The opening fit
  ("Rendering" below) happens once, at page load.
- An open popup stays open when its incident is still pinned, and shows the
  incident's current details. When its incident is gone, the popup closes
  and focus moves to the map itself, which then has its focus ring.
- The screen-reader summary's count follows the pins. The summary is not a
  live region, so a refresh announces nothing.
- **Hidden tab.** While the tab is hidden, the map doesn't poll. When the tab
  becomes visible again, it refreshes once straight away and then every 15
  seconds from that refresh.
- **One read at a time.** A refresh doesn't start while the previous one is
  still in flight. Leaving the page cancels a read in flight.
- **Failure.** A failed refresh (network error, timeout, or any non-`200`
  answer) keeps the pins already on screen and tries again at the next
  interval. It never empties the map, never shows the retry card, and shows
  no message. A `401` means the session ended: the map stops polling and
  keeps its pins until the page is reloaded.
- **`GET /api/v1/incidents`** answers `200 { incidents }`, where `incidents`
  is the same list the page loads with, `listMapIncidents()`, in the same
  order, with each item cut to the same fields by `toMapIncident`. A
  signed-out request answers `401 UNAUTHORIZED`. A failed read answers
  `500 INTERNAL_ERROR`. Errors use the one shape
  `{ error: { code, message } }`, and no raw error reaches the client. The
  response is never cached. With `mta=1` it also carries the subway-alert
  layer's list ([mta-alert-layer](./mta-alert-layer.md)).

**The screen**
- The map is the home screen. It fills the viewport, behind a floating
  layer that holds the location bar, the map controls, the facility key and
  its switch. Sign-out is in the nav, and on the Contacts tab, not here. There is no page scroll and no feed on this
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
  navy, down the right-hand side. The facility switch and key, and the
  subway-alert switch beside the facility switch, sit in the bottom-left
  corner. Both clear the nav dock.
- Under 768px the frame is the phone column. From 768px it fills the
  viewport to the right of the nav rail, and the facility stack and
  attribution drop to the bottom edge, with no dock to clear; see "The page
  shell" in [design-system](../design-system.md).
- Tiles come from OpenStreetMap, and the map shows the OpenStreetMap
  attribution.
- Scrolling with the mouse wheel over the map scrolls the page; it doesn't
  zoom the map, so the page can't trap the scroll. Zoom uses the zoom
  buttons, `+`/`-` or a pinch.
- Before facility results arrive, the map fits the pins that lie inside
  New York City (south 40.47, west −74.3, north 40.95, east −73.68) with
  padding and zooms in no further than level 15. Pins outside the city,
  such as statewide weather alerts, are still drawn and counted, but they
  don't widen the opening view; the user reaches them by zooming out. With
  no pin inside the city, the map starts centered on New York City
  (40.7128, −74.006) at zoom 11; with no incidents at all, the summary also
  says there are no active incidents. A saved location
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
  the same order as the list. Pins that a refresh adds come after them,
  until the page is reloaded (see Constraints & decisions).
- Emergency-service pins follow incident pins in keyboard order and use a
  distinct symbol and color for each facility type: a siren for a police
  station, a fire extinguisher for a fire station, a medical cross for an
  emergency department. None of them is the glyph of an incident category,
  so a facility pin is never read as an incident. Their accessible names
  include the facility type and name when available.
- On the full-screen map the facility layer's switch is a horizontal pill of
  the three symbols, in the bottom-left corner above the nav. It carries
  `aria-pressed`, and a border marks it when the layer is on.
- The facility key sits directly above that pill: a white card naming each
  type's symbol, color and name, plus the sample-mode warning (see
  [nearby-emergency-services](../location/nearby-emergency-services.md)).
  Each row is a toggle that shows or hides that type's pins; a hidden
  type's symbol also fades on the pill. It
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
  carrying the facility type's symbol on a round tile, the facility's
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
| Tab | map | Moves through incident pins in feed order, then subway-alert pins when that layer is on, then facility pins by distance, then zoom buttons and attribution |
| Enter or Space | facility pill | Switches the facility layer, and reopens the key |
| Enter or Space | facility key row | Shows or hides that facility type's pins |
| Enter or Space | pin | Opens the popup and moves focus to its title (Enter on an open pin closes it) |
| Tab / Shift+Tab | inside popup | Move between its action link and "Close popup" |
| Escape | pin or inside popup | Closes the popup; focus goes back to the pin |
| Enter | "Full report" | Opens that incident's detail page, with its timeline |

Every focusable part of the map shows a visible focus ring. Leaflet's own
link styles and focus handling are not relied on for this. A ring is drawn
where nothing clips it: the map's own ring and the zoom buttons' rings sit
just inside their edges, because the map's frame and the zoom panel both cut
off anything drawn outside them.

**Kept clear of the overlays.** The location bar floats over the top of the
map and, on phones, the nav dock over its bottom; the facility stack (status
card, key and switch) and the report button sit above the dock, and the zoom
and locate controls down the right side. A pin that takes focus is panned
until it sits at least 8px clear of all of them, and so is a popup once it
has drawn. The facility stack and the report button count as covering the
bottom edge whatever their shape, so a tall key never walls off the left of
the map. A popup taller than the clear space keeps its top, where its
title and close button are, in view. Leaflet's own panning is switched off
on every pin and popup, because it only keeps them inside the map's edge,
which those overlays cover. A pin focused while the map is still moving (a
recentring glide, say) is panned once the move ends, since a pan in the
middle of the glide would be undone by it. The pan honours reduced motion.

**Reduced motion.** With `prefers-reduced-motion: reduce`, every move the map
makes on its own or from its controls is a jump, not a glide: the zoom
buttons, recentring on the device or a newly saved location, fitting the
facility pins, and the overlay pan above. Leaflet's gesture animations
(double-tap and pinch zoom, marker zoom, tile fade) are off for a map opened
with the setting on.

## Examples

| State / input | Behavior |
|---|---|
| Three active incidents: CRITICAL, HIGH and LOW | Three incident pins in feed order, their category glyphs on red, orange and blue circles with "C", "H" and "L" badges; the view fits all three |
| City facilities are returned | Facility pins appear with separate type symbols; the view fits the facilities |
| Facility layer switched on | The pill reads as pressed and the key opens above it; switching the layer off removes both |
| Key closed, layer left on | The key goes; the pins, the pill and the warning on the pins stay |
| "Fire station" pressed in the key | Fire station pins go and its row and pill symbol fade; the view does not move |
| One active incident | One pin; the view zooms to level 15, not closer |
| Tab reaches a pin hidden under the nav dock | The map pans until the pin sits clear above the dock |
| A pin near the top edge is opened | The map pans until the popup's top sits below the location bar |
| Three pins in the city and a weather alert near Buffalo | The view fits the three city pins; the Buffalo pin is on the map but off screen until the user zooms out |
| Only upstate pins, no saved location | Map centered on NYC at zoom 11; the summary still counts the upstate pins |
| No saved location; user leaves the Home tab and comes back | The map opens on the same city fit, not on the whole state |
| No active incidents | Map centered on NYC at zoom 11; summary says no active incidents are shown |
| Any incidents, and a saved location | The map opens on the saved location, not on the incident fit |
| An incident is `RESOLVED` | It isn't in the feed, so it has no pin |
| An active MTA alert has no point | It remains in the Feed tab but has no map pin on either layer |
| 50 open MTA alerts are newer than an open, located 311 incident | The 311 incident still has its pin; the alerts are on the subway-alert layer, or in the Feed tab if they have no point |
| An active MTA alert has a point; the subway-alert layer is off | No pin |
| The same alert with the subway-alert layer on | Its pin and popup show its MTA source label |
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
| Map open; someone files a report | Its pin appears within 15 seconds, without a reload |
| Map open; a pinned report is closed with **Not there** or expires | Its pin disappears within 15 seconds |
| A pinned incident goes from `ACTIVE` to `INVESTIGATING` | Same pin; its popup's small print reads "Investigating" |
| User panned and zoomed away from the opening view; a refresh adds a pin | The view stays where the user left it |
| A popup is open on an incident that a refresh doesn't change | The popup stays open |
| A popup is open on an incident that a refresh removes | The popup closes; focus moves to the map |
| Keyboard focus is on an unchanged pin during a refresh | Focus stays on that pin |
| Tab hidden for 5 minutes | No requests while hidden; one request on return, then every 15 seconds |
| Database stopped while the map is open | Pins stay; no message; the next refresh after it restarts updates them |
| Session expires while the map is open | `GET` answers `401`; polling stops; pins stay |
| `GET /api/v1/incidents` signed out | `401 UNAUTHORIZED` in the standard shape |
| `GET /api/v1/incidents` signed in | `200`; the same ids in the same order as the page load, each with only the map's fields (no `description`) |

## Verify
- `pnpm vitest run tests/unit/incident-map-model.test.ts` covers how far the
  overlays cover the map and the pan that clears a pin or popup of them.
- `pnpm vitest run tests/unit/incident-map-model.test.ts`: severity and
  facility styles (distinct colors, severity letters and facility symbols,
  no facility symbol reused from an incident category, 4.5:1 contrast with
  white),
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
  each map item has coordinates; feed-only alerts and MTA alerts are
  excluded.
- `pnpm vitest run tests/unit/incident-map-model.test.ts` also covers
  `mergeIncidents`: a new incident is added, a gone one is dropped, a changed
  one is replaced, and an unchanged one is the identical object it was
  before, so its pin element survives.
- `pnpm vitest run tests/unit/incident-poller.test.ts`: the polling, with
  fake timers and a fake `fetch`. It polls every 15 seconds while visible,
  makes no request while hidden, refreshes once on return, never overlaps
  two reads, keeps the last list on a failure and stops on `401`.
- `pnpm vitest run tests/integration/map-incidents-route.test.ts`: `GET`
  answers `401` signed out, returns the same ids in the same order as
  `listMapIncidents()`, which is the feed order without location-less
  incidents or MTA alerts, returns no `description`, and still returns an
  older located incident when 50 newer ones have no coordinates or are MTA
  alerts.
- **Refresh drill** (two browsers, signed in as different users, `pnpm dev`
  running):
  1. Leave the map open in browser A. In browser B, file a report. The pin
     appears in A within 15 seconds, without a reload.
  2. In A, pan and zoom away and open a popup on some other incident. Wait
     through a refresh: the view hasn't moved, and the popup is still open.
  3. In B, close the report with **Not there** (or close it as its reporter).
     The pin disappears from A within 15 seconds. If its popup was open in A,
     it closes and focus is on the map.
  4. With the Network tab open in A, switch to another tab for a minute:
     no requests to `/api/v1/incidents`. Switch back: one request straight
     away.
  5. Stop the `db-server` process. The pins stay and no message appears.
     Restart it: the next refresh succeeds.
- With `pnpm dev` running and incidents seeded, at `http://localhost:3000`:
  - **Keyboard only, mouse in a drawer:** walk the table above row by row.
    After every row, check where focus ended up.
  - **Overlays, on a 390px-wide phone:** pan so a pin sits under the nav
    dock, then Tab to it: the map moves it up into view. Open a pin near the
    top edge: the popup's title and close button end below the location
    bar, not under it.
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
- The map uses `listMapIncidents` (city-wide, at most 50 items, newest
  first), not the nearby route. That way it works on a fresh clone without
  Upstash and follows the Feed tab's order. Switching to
  `/api/v1/incidents/nearby` around the user's location is a behavior change
  to this spec.
- **The coordinate and source filters run in the query, before the 50-item
  limit.** There can be over a hundred open MTA alerts at once. Taking the
  feed's 50 newest and dropping the location-less ones afterwards let those
  alerts fill every place and left the map empty while pinnable incidents
  existed; MTA alerts with points would do the same, so they are left out
  too and have their own layer. The map and the Feed tab therefore read
  separate queries that share one order and one row shape.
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
- **Refresh polls; it doesn't use a push channel.** Polling matches the Feed
  tab and needs no new infrastructure. The pg_notify/SSE path in
  [ADR-0007](../../adr/0007-pg-notify-sse.md) was decided for thumbnails, so
  using it for incidents would need its own ADR.
- **The map refreshes through a JSON route, not `router.refresh()`.** Re-running
  the page would also re-read the saved location from Upstash every 15
  seconds for every open map, and re-render the whole map screen. `GET`
  makes one Postgres read and sends only the pins' fields.
- **15 seconds.** Each open, visible map makes 4 small reads a minute: one
  indexed query for at most 50 rows. Production runs with a single database
  connection (`PG_POOL_MAX=1`, see [deploy](../deploy.md)), and at that rate
  20 open maps add about one query a second, each a few milliseconds long.
  The Feed tab keeps its 60 seconds
  ([incident-feed](./incident-feed.md)), so for up to a minute the two
  screens can disagree.
- **Unchanged incidents stay the identical object.** The pin icons are
  memoized per incident, and a new icon object makes react-leaflet replace
  the pin's element, which drops keyboard focus. `mergeIncidents` hands back
  the previous object for every incident whose map fields are unchanged, so
  only the pins that changed are rebuilt.
- **The opening fit is the city, not every pin.** The weather-alert source
  covers all of New York State, so fitting every pin opened the map on the
  whole state, with the city a speck in one corner. The box is the one the
  facility search uses (`packages/services/src/openstreetmap.ts`); the two
  are kept in step by hand, because the web app does not import the
  services package's internals.
- **The view is set once.** `MapContainer` reads its center, zoom and bounds
  only when it mounts, so new incidents can't refit the map. That is the
  rule, not a side effect: a map that jumped every 15 seconds couldn't be
  used.
- **Pins added by a refresh come last in Tab order.** Leaflet appends a new
  marker's element after the existing ones, so a new incident, which is
  first in feed order, is the last pin Tab reaches until the page is
  reloaded. Putting it first would mean re-adding every pin, which drops
  focus from the one the user is on. The skip link's list is always in feed
  order.
- **A failed refresh is silent.** The pins on screen were right at the last
  read, and the next read is 15 seconds away. A message on every blip would
  be noise on a phone with a weak signal.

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
- Push-based pin updates (pg_notify/SSE), animating new pins, and a
  "N new incidents" notice: no spec yet.
- The subway-alert layer, its switch and its query: see
  [mta-alert-layer](./mta-alert-layer.md).
- Refreshing facility pins: they load once, when the layer is first switched
  on (see [nearby-emergency-services](../location/nearby-emergency-services.md)).
- The Feed tab's 60-second refresh: see [incident-feed](./incident-feed.md).
- Clustering dense pins, and drawing a search radius: no spec yet.
- Forced-colors tuning for pin colors: no spec yet.
- The feed cards themselves (layout, severity badge colors): no spec yet.
