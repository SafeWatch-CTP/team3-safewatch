---
type: feature
---
# A user can browse recent incidents in the Feed tab, filter them by category, and open one for its details

## Why
The home page is a map-first dashboard sorted by severity. A user who wants
to know "what just happened" needs a plain list, newest first, that they can
narrow to the kind of event they care about (fire, medical, crime) and open
for the full story, without reading raw dispatch data.

## Where it lives
- `apps/web/app/incident_feed/page.tsx`: the Feed tab (`/incident_feed`); reads the
  `category` query parameter and lays out the header, filter and list.
- `apps/web/app/incident_feed/incident-feed-list.tsx`: reads the incidents and
  renders the count bar, the cards and the empty states.
- `apps/web/app/incident_feed/category-strip.tsx`: reads the feed once more to
  count each category, and renders the chip grid.
- `apps/web/app/incident_feed/categories/`: the chip grid
  (`CategoryGrid.tsx`), one chip (`CategoryButton.tsx`), the colour and icon
  tokens (`categories.ts`) and the chip-id <-> `IncidentCategory` mapping
  (`mapping.ts`).
- `apps/web/app/incident_feed/feed-refresh.tsx`: the 60-second refresh and the
  "Refresh" button.
- `apps/web/app/incident_feed/relative-time.ts`, `relative-time-label.tsx`: the
  relative-time wording and the self-updating label.
- `apps/web/app/incident_feed/labels.ts`: the display words for categories,
  severities and statuses.
- `apps/web/app/incident_feed/[id]/page.tsx`: the incident detail view, and
  the address split that separates the street from the borough.
- `apps/web/app/incident_feed/distance-tile.tsx`: the detail view's distance
  tile, specified in
  [distance-to-incident](../location/distance-to-incident.md).
- `apps/web/components/bottom-nav.tsx`: the Feed tab link, marked current on
  `/incident_feed` and on every page under it.
- `packages/domain/src/queries/incidents.ts`: `listRecentIncidents`, which
  also carries each incident's `status` for the home map, and
  `getIncidentDetail`, which also selects `latitude` and `longitude` for the
  distance tile.
- `packages/domain/src/zod_schemas/incidents.ts`: `ListRecentIncidentsSchema`
  (the existing `GetIncidentByIdSchema` validates the detail id).

## Behavior
Both pages derive the acting user via the identity seam (see
[auth](../auth.md)). A signed-out visitor, or a session that has expired, is
sent to the landing page.

**Feed — `/incident_feed`**
- Lists incidents whose status is `ACTIVE` or `INVESTIGATING`, newest first
  by `createdAt`, at most 50. Severity does not affect the order.
- Uses the same frosted blue panel, rounded surfaces, and accent gradients as
  the Contacts screen. Category filters and refresh controls use the shared
  accent palette; incident cards remain translucent neutral surfaces with
  severity shown as a word.
- Each card shows the title, category, severity (as a word, not only a
  color), description, address (or "Location unavailable") and the time as a
  relative label: "Just now", "5 mins ago", "2 hrs ago", "3 days ago" ("1 min
  ago", "1 hr ago", "1 day ago" for one). The exact time is the `<time>`
  element's `dateTime` and its tooltip. The whole card is a link to the detail
  view, and carries the selected category so the detail's back link can
  restore it.
- A card's footer adds two lines only when they are true: "N reports" when the
  incident has that many updates, and "Updated <relative time>" when
  `updatedAt` is at least a minute past `createdAt`. An incident with neither
  shows only the created time, never a zero or an empty dash.
- The category is shown as a coloured disc carrying that category's icon, in
  the same tint and strong colour its filter chip uses, so a chip and the
  cards it selects read as one colour.
- A card whose incident has a generated summary shows that summary in the card
  body in place of the description, and carries an "AI summary" chip in its
  footer. A card without one shows the description and no chip. See
  [ai-incident-summary.md](ai-incident-summary.md).
- Above the cards, a bar states the count of what is listed and the order
  ("3 incidents · Newest first"), with "Clear" — a link back to the
  unfiltered feed. It is always shown in the accent colour; with nothing
  filtered it simply re-lands on the unfiltered feed, and carries
  `aria-disabled` so it is not announced as an action with an effect.
- The labels are recomputed every 30 seconds without a request.
- **Filter.** A three-column grid of chips selects one category at a time, in
  this order: Fire, Crime, All / Severe weather, Other, Medical /
  Traffic hazard, Civil unrest, Uncategorized. Each chip is a link, so the choice is
  the `category` query parameter (`/incident_feed?category=FIRE`): a filtered
  feed can be linked and survives a reload. The current choice carries
  `aria-current="true"` and is the only chip drawn with a border; colour is
  never the only marker.
- An idle chip is a flat tinted fill with a transparent border of the same
  width the selected one uses, so selecting a chip never shifts the grid.
- Each chip carries the number of incidents in that category currently in the
  feed, and "All" carries the total. The counts come from the same unfiltered
  read the feed uses, so they are capped at 50 like the feed itself, and a
  category with none reads 0 rather than disappearing. The chips stream in
  behind their own skeleton, independently of the list.
- A long label never truncates: the grid steps the font down, and then drops
  the icons, until the tightest label fits. The step is shared by every chip,
  so the grid always reads at one size rather than a word at a time.
- A chip's wording is shortened where the full category name does not fit the
  column — "Weather", "Traffic", "Unrest", "Unknown". The full name is the
  chip's accessible name, so a screen reader still hears "Uncategorized".
- The `category` value is validated with `ListRecentIncidentsSchema` against
  the `IncidentCategory` enum. An unknown value is ignored and the unfiltered
  feed is shown; it is not an error page.
- **Refresh.** The list re-reads every 60 seconds while the browser tab is
  visible, and the "Refresh" button re-reads on demand. A refresh keeps the
  selected category and does not replace the list with a spinner; the button
  is disabled while a refresh is in flight.
- **Empty.** With no incidents at all: "No active incidents right now" and a
  "Check again" button. With a category selected and none matching: "No
  <category> incidents right now" and a "Show all" link.
- **Loading and error.** The list streams in behind a skeleton the size of a
  few cards. If the read fails, only the list region is replaced by the retry
  card "Couldn't load the incident feed" with "Try again"; the header, filter
  and bottom nav stay usable (see [web](../web.md), async honesty).

**Detail — `/incident_feed/[id]`**
- Shows the title, category, severity, status, address, description, created
  time, how far away it is, and the incident's updates as a timeline.
- The page is laid out top to bottom as: the back control, the header, the
  address card, the pair of small tiles, the description, then the updates.
  Each block is a bordered white card on a white page, so the page reads as
  one surface rather than a panel floating on a tint.
- **The back control** is a round icon button at the top left carrying a left
  arrow, with the accessible name "Back to feed". It returns to the feed with
  the previous category still selected.
- **The header** leads with the category: the same glyph the map pin carries
  (see [incident-pin](./incident-pin.md)) on a tinted square, beside the
  category in plain words. Then the title, then the chips: the severity, as a
  word on the accent, and the status, as a word with a dot beside it, and on
  a resident's report a third, "Community report" (see
  [community-report-label](community-report-label.md)). No chip is red; red
  means SOS only (see [design-system](../design-system.md)).
- **The address card** splits the stored address at its first comma: the
  street part is the card's first line, and the borough the ingest appends is
  title-cased on the line under it ("W 42 St & 7 Ave" over "Manhattan"). An
  incident with no address reads "Location unavailable" and shows no second
  line.
- The address card carries a "Go" link when there is an address, which opens
  Google Maps directions in a new tab with the address text as the
  destination. It is omitted entirely when there is no address, rather than
  shown pointing nowhere.
- **The tiles** are a pair: the reported time on the left as a relative label,
  and the distance on the right. The distance tile is specified in
  [distance-to-incident](../location/distance-to-incident.md).
- **The updates** are listed newest first, down a vertical rule with a dot per
  entry. The newest entry's dot is the accent and every older one is muted, so
  the latest word on the incident is the one the eye lands on. Each entry is
  its relative time over its message. With none, the section reads "No updates
  yet."
- The section headings ("Details", "Updates") are small uppercase labels.
  They are still headings, so a screen reader can jump between them.
- Any status can be opened by id, so a link to an incident that has since
  resolved still works and shows its status.
- An id that is not a well-formed cuid, or matches no incident, shows the
  not-found page (404, never 403).
- The incident's alerts are not read and never reach the browser.

## Examples

| State / input | Behavior |
|---|---|
| Three active incidents created 2 min, 40 min and 3 hr ago | `/incident_feed` lists them in that order, labelled "2 mins ago", "40 mins ago", "3 hrs ago" |
| A CRITICAL incident from yesterday and a LOW incident from a minute ago | The LOW one is listed first (newest wins, not severity) |
| `?category=FIRE`, one FIRE and two MEDICAL incidents | Only the FIRE card; "Fire" is `aria-current`; the chips read Fire 1, Medical 2, All 3 |
| An incident with three updates, last edited 6 minutes after it was reported | Its card footer reads "… · 3 reports · Updated 6 mins ago" |
| An incident with no updates, never edited | Its card footer shows the created time alone |
| A category with no incidents in the feed | Its chip still shows, reading 0 |
| `?category=FIRE`, no FIRE incidents | "No Fire incidents right now" and a "Show all" link |
| `?category=BANANA` | The unfiltered feed; "All" is current |
| An incident is `RESOLVED` | It is not in the feed |
| 60 seconds pass and a new incident was created | It appears at the top without a page reload |
| Select a card | `/incident_feed/<id>` with its details and timeline |
| `/incident_feed/<well-formed id, no such incident>` | 404 page |
| `/incident_feed/not-a-cuid` | 404 page |
| `/incident_feed/<id of a RESOLVED incident>` | The detail view, status "Resolved" |
| An incident with three updates | The detail view lists them newest first, the newest with an accent dot |
| An incident with no updates | The Updates section reads "No updates yet." |
| Address "W 42 ST & 7 AVE, MANHATTAN" | The card reads "W 42 ST & 7 AVE" over "Manhattan" |
| An incident with no address | "Location unavailable", no second line, and no "Go" link |
| Press "Go" on the address card | Google Maps directions open in a new tab for that address |
| Database stopped | "Couldn't load the incident feed" with "Try again"; header, filter and nav still work |
| Signed out | Redirected to `/` |

## Verify
- Run `pnpm vitest run tests/integration/incident-feed.test.ts
  tests/integration/incident-feed-ui.test.ts` for the queries (order,
  category filter, status filter, limit, detail without alerts), the
  relative-time wording and the category labels, and `pnpm test` for the
  schema rules.
- Manual check with `pnpm dev` running and some seeded incidents:
  - Open `/incident_feed` and confirm newest-first order and relative labels.
  - Click "Fire", reload the page, and confirm the filter persists in the URL,
    that the Fire chip is the selected one, and that the count bar and the
    chip counts agree with the cards on screen.
  - Create an incident, wait up to 60 seconds without touching the page, and
    confirm it appears.
  - Stop the database and press "Refresh": only the list region shows the
    retry card.
  - Keyboard only: Tab reaches each category chip, "Clear" and each card, and
    Enter follows them; every stop shows a visible outline.
  - Open an incident with updates: confirm the newest is at the top with the
    accent dot, and that the back control returns to the filter you came from.
  - Keyboard only on the detail view: Tab reaches the back control and "Go",
    each with a visible outline; confirm the back control is announced as
    "Back to feed" and not as an arrow, and that the distance tile is not a
    stop.

## Constraints & decisions
- `listRecentIncidents` selects `status` even though a feed card does not
  print it, because the home map's popups do (see
  [incident-map](incident-map.md)) and both screens read the one query. The
  query's field set is asserted in
  `tests/integration/incident-feed.test.ts`, so adding a field is a
  deliberate change and not a drift.
- Incidents are public safety data with no owning user, so these queries are
  not scoped by the current user; every signed-in user sees the same feed.
  The user is still required, so the pages are not open to the internet.
- The feed is ordered by recency, unlike the home page list, which is
  severity first. They answer different questions ("what just happened" vs
  "what is worst right now"), so each has its own query.
- The category filter is a query parameter read on the server, not client
  state, so it works without JavaScript and cannot disagree with the URL.
- Auto-refresh is a 60-second poll, not a push channel. A live stream would
  need its own decision (see [ADR-0007](../../adr/0007-pg-notify-sse.md)).
- Auto-refresh pauses while the browser tab is hidden, so a background tab
  does not poll the database.
- The feed is not paginated; it shows the newest 50.
- "Police" in the issue's vocabulary is the `CRIME` category; the label is
  "Crime".
- Severity is shown as a word on a neutral or blue chip, never red: red means
  SOS only (see [design-system](../design-system.md)).
- The detail view omits alerts because they are per-user notification
  records, not incident content.
- Updates are listed newest first even though `getIncidentDetail` returns them
  oldest first. The query's order is the one a timeline wants and the one the
  JSON API in [nearby-and-detail](nearby-and-detail.md) serves; the page
  reverses a list that is at most a handful of entries rather than the two
  callers disagreeing about the query.
- The detail view draws the category glyph from the same table the map's pins
  use, via the shared `CategoryGlyph` component, so the glyph on a pin and the
  glyph on the page that pin opens cannot drift apart. See
  [incident-pin](./incident-pin.md).
- The "Go" link sends Google Maps the address as text, while the map's
  facility popups send coordinates. The address is what a user would have
  typed and survives a bad geocode; a facility has a name but not always an
  address, so it has to use its point.
- The relative label is computed from the client clock and may differ from
  the server-rendered text at a boundary; hydration warnings are suppressed
  on that one element and nothing else.

## Out of scope
- Filtering by region. `Incident` has coordinates and a free-text address
  but no region field, so there is nothing to filter on yet; no spec yet.
  Radius search from the user's location is
  [nearby-and-detail](nearby-and-detail.md).
- Dispatch audio on the detail view: no audio is stored or played; no spec yet.
- How far away an incident is, and the permission it needs: see
  [distance-to-incident](../location/distance-to-incident.md).
- Filing a report, see [self-report](self-report.md); the "Community report" label on its card and detail page, see [community-report-label](community-report-label.md). Community flagging; no spec yet.
- The map and the severity-ordered list on the home page — see
  [incident-map](incident-map.md).
- The JSON detail and nearby APIs — see
  [nearby-and-detail](nearby-and-detail.md).
