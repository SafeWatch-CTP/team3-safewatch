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
  `category` and `q` query parameters and lays out the header, search, filter and list.
- `apps/web/app/incident_feed/incident-feed-list.tsx`: reads the initial page;
  `incident-feed-cards.tsx` renders the cards, count, empty and pagination states;
  `feed-pagination.ts` rebuilds loaded pages on refresh.
- `apps/web/app/api/v1/incidents/feed/route.ts`: validates and serves additional
  feed pages to signed-in users.
- `apps/web/app/incident_feed/category-strip.tsx`: reads the feed once more to
  count each category, and renders the chip grid.
- `apps/web/app/incident_feed/categories/`: the chip grid
  (`CategoryGrid.tsx`), one chip (`CategoryButton.tsx`), the colour and icon
  tokens (`categories.ts`) and the chip-id <-> `IncidentCategory` mapping
  (`mapping.ts`).
- `apps/web/app/incident_feed/feed-refresh.tsx`: the 60-second refresh and the
  "Refresh" button.
- `apps/web/app/incident_feed/feed-location-pill.tsx` reads the saved point
  on the server, and `apps/web/app/incident_feed/feed-location.tsx` draws the
  header's location pill;
  `labelForPoint` in `apps/web/app/_components/recent-addresses.ts` names the
  saved point.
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
- `packages/domain/src/queries/incidents.ts`: `listIncidentFeedPage` and
  `listRecentIncidents`, which
  also carries each incident's `status` for the home map, and
  `getIncidentDetail`, which also selects optional `latitude` and `longitude`
  for the distance tile.
- `packages/domain/src/zod_schemas/incidents.ts`: `ListRecentIncidentsSchema`
  `IncidentFeedSearchSchema` and `IncidentFeedPageSchema` (the existing
  `GetIncidentByIdSchema` validates the detail id).

## Behavior
Both pages derive the acting user via the identity seam (see
[auth](../auth.md)). A signed-out visitor, or a session that has expired, is
sent to the landing page.

**Feed — `/incident_feed`**
- Lists incidents whose status is `ACTIVE` or `INVESTIGATING`, newest first
  by `createdAt` and then id, initially 50. Severity does not affect the order.
- **Location pill.** Under the title, a pill names the user's saved location
  (see [user-location](../location/user-location.md)). The server stores only
  coordinates, so the words are the address from this browser's recent list
  that lies within about 11m of the saved point; with no such address
  (a device or coordinate save, another browser, cleared storage) it reads
  "Your saved location". With nothing saved, or the store unreachable, it
  reads "No location saved". Its link, "Change" or "Set location", opens the
  map, whose location bar sets it. The pill is information only: the feed is
  not filtered or sorted by distance, so it shows no distance. It streams in
  its own boundary, so a slow location store delays the pill, never the
  list.
- **Load more.** When older matching incidents exist, a "Load more" button
  appends up to 50 at a time, in the same order, until none remain. It keeps
  the selected category and search term; a category or search change starts
  again with its first 50. The count bar shows the number of cards currently
  displayed.
- **Search.** A labelled search field searches all active and investigating
  incidents, not just cards already loaded. Submitting searches for a
  case-insensitive substring in the title, description or address. Leading
  and trailing whitespace is ignored; an empty search removes the search
  filter. Search terms are limited to 100 characters. The term is kept in the
  `q` URL parameter so the search survives reloads and can be shared.
- An invalid or oversized search in a page URL is announced instead of
  running a search; an invalid API search is rejected with a validation error.
- Search combines with the selected category. Changing categories preserves
  the search, and clearing the search preserves the category. The category
  chip counts continue to describe the unfiltered first 50 incidents, not
  search results. The map is unchanged.
- When a search has no matches, the list says "No incidents match your search"
  and offers a way to clear the search. Opening a result and returning from
  its detail view preserves the search and selected category.
- The button shows a loading state and is disabled while a request is in
  flight. On failure, the cards remain visible and an error with a retry
  action is announced. The button is absent when there are no more results.
- Uses the same frosted blue panel, rounded surfaces, and accent gradients as
  the Contacts screen. Category filters and refresh controls use the shared
  accent palette; incident cards remain translucent neutral surfaces with
  severity shown as a word.
- Each card shows the title, category, severity (as a word, not only a
  color), description, address (or "Location unavailable") and the time as a
  relative label: "Just now", "5 mins ago", "2 hrs ago", "3 days ago" ("1 min
  ago", "1 hr ago", "1 day ago" for one). The exact time is the `<time>`
  element's `dateTime` and its tooltip. The whole card is a link to the detail
- A public source label appears when the incident has one (currently `MTA`);
  raw source values are never sent to the page. The whole card is a link to the detail
  view, and carries the selected category so the detail's back link can
  restore it. The link is named by the title, the category line and the
  severity ("High severity"), and described by the address, so a screen
  reader does not read the whole description as the link's name.
- A card's footer adds two lines only when they are true: "N reports" when the
  incident has that many updates, and "Updated <relative time>" when its
  newest timeline update was posted at least a minute after `createdAt`. The
  time is that update's, so "Updated" always points at an entry the detail
  page's timeline shows. Writes that add no timeline entry (an AI summary
  attempt, a source editing an alert's text) never make a card read as
  updated. An incident with neither shows only the created time, never a
  zero or an empty dash.
- The category is shown as a coloured disc carrying that category's icon, in
  the same tint and strong colour its filter chip uses, so a chip and the
  cards it selects read as one colour.
- A card whose incident has a generated summary shows that summary in the card
  body in place of the description, and carries an "AI summary" chip in its
  footer. A card without one shows the description and no chip. See
  [ai-incident-summary.md](ai-incident-summary.md).
- Above the cards, a bar states the count of what is listed and the order
  ("3 incidents · Newest first"), with "Clear" — a link that clears the
  category while retaining any search. It is always shown in the accent colour;
  with no category selected it leaves the feed unchanged and carries
  `aria-disabled` so it is not announced as an action with an effect.
- The labels are recomputed every 30 seconds without a request.
- **Filter.** A three-column grid of chips selects one category at a time, in
  this order: Fire, Crime, All / Severe weather, Other, Medical /
  Traffic hazard, Civil unrest, Unknown category. Each chip is a link, so the choice is
  the `category` query parameter (`/incident_feed?category=FIRE`): a filtered
  feed can be linked and survives a reload. The current choice carries
  `aria-current="true"` and is the only chip drawn with a border; colour is
  never the only marker.
- An idle chip is a flat tinted fill with a transparent border of the same
  width the selected one uses, so selecting a chip never shifts the grid.
- Each chip carries the number of incidents in that category currently in the
  first 50 incidents, and "All" carries their total. The counts come from the
  same unfiltered first-page read, so they are capped at 50, and a
  category with none reads 0 rather than disappearing. The chips stream in
  behind their own skeleton, independently of the list.
- A long label never truncates: the grid steps the font down, and then drops
  the icons, until the tightest label fits. The step is shared by every chip,
  so the grid always reads at one size rather than a word at a time.
- A chip's wording is shortened where the full category name does not fit the
  column — "Weather", "Traffic", "Unrest", "Unknown". The full name is the
  chip's accessible name, and it always contains the visible word ("Severe
  weather", "Unknown category"), so a voice-control user can say what they
  see.
- The `category` value is validated with `ListRecentIncidentsSchema` against
  the `IncidentCategory` enum. An unknown value is ignored and the unfiltered
  feed is shown; it is not an error page.
- **Filters.** The filter button beside Refresh (named "Filters") moves focus
  to the category chips: the selected chip, or "All". The chips form a group
  named "Filter by category". Pressed before the chips have streamed in, it
  moves focus when they arrive, unless focus has gone elsewhere first.
- **Refresh.** The list re-reads every 60 seconds while the browser tab is
  visible, and the "Refresh" button re-reads on demand. A refresh keeps the
  selected category, search term and number of pages already loaded, updates the
  visible list from the newest incidents, and does not replace it with a
  spinner. The refresh button is disabled while the initial server read is in
  flight, and "Load more" is disabled while loaded pages are rebuilt.
- **Empty.** With no incidents at all: "No active incidents right now" and a
  "Check again" button. With a category selected and none matching: "No
  <category> incidents right now" and a "Show all" link.
- When a press removes the control that had focus ("Check again" finding
  incidents, Load more coming back with an empty last page, a retry that
  leaves no more pages), focus moves to the count line ("12 incidents ·
  Newest first"), or to the empty card's message when nothing is left to
  count. "Load more" otherwise hands focus to the first card it added. Either
  move happens only if focus is still on the pressed control or has fallen to
  the page; focus the user moved elsewhere during the request stays put.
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
  the previous category and search still selected.
- **The header** leads with the category: the same glyph the map pin carries
  (see [incident-pin](./incident-pin.md)) on a tinted square, beside the
  category in plain words. Then the title, then the chips: the severity, as a
  word on the accent, and the status, as a word with a dot beside it, and on
  a resident's report a third, "Community report" (see
  [community-report-label](community-report-label.md)). No chip is red; red
  means SOS only (see [design-system](../design-system.md)).
- An MTA incident also has an `MTA` source chip in the header.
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
| Saved "350 5th Avenue, Manhattan, New York" from the map's address field | The pill reads that address, with "Change" |
| Saved with "Use my location", at a point no recent address matches | The pill reads "Your saved location", with "Change" |
| Nothing saved | The pill reads "No location saved", with "Set location" |
| `?category=FIRE`, one FIRE and two MEDICAL incidents | Only the FIRE card; "Fire" is `aria-current`; the chips read Fire 1, Medical 2, All 3 |
| An incident with three updates, the newest posted 6 minutes ago and well after it was reported | Its card footer reads "… · 3 reports · Updated 6 mins ago" |
| An incident with no updates whose AI summary was attempted 2 minutes ago | No "Updated" line; the footer shows only the created time |
| An MTA alert whose text the feed changed, with no updates | No "Updated" line |
| An incident whose only update was posted 30 seconds after it was reported | "1 report", and no "Updated" line |
| An incident with no updates, never edited | Its card footer shows the created time alone |
| A category with no incidents in the feed | Its chip still shows, reading 0 |
| 51 active incidents match the selected category | The first 50 appear; "Load more" adds the last one and disappears |
| More than 50 incidents share a creation time | Each appears once in deterministic order across pages |
| Loading another page fails | Existing cards remain and a retry is offered |
| Two pages are loaded and the feed refreshes | Up to 100 newest matching incidents remain visible, without duplicates |
| A category is selected after loading more | The selected category starts at its first 50 incidents |
| Search `flood` | Active or investigating incidents with `flood` in the title, description or address appear, regardless of case |
| Search `flood` with Fire selected | Only matching Fire incidents appear, 50 at a time |
| A search term has no matches | "No incidents match your search" and a way to clear it |
| Search consists only of spaces | The search filter is removed |
| Search field input exceeds 100 characters | The field does not accept more than 100 characters |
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
| MTA alert without a known stop | Feed card shows `MTA` and "Location unavailable"; the map has no pin |
| Press "Go" on the address card | Google Maps directions open in a new tab for that address |
| Database stopped | "Couldn't load the incident feed" with "Try again"; header, filter and nav still work |
| Signed out | Redirected to `/` |

## Verify
- Run `pnpm vitest run tests/integration/incident-feed.test.ts
  tests/integration/incident-feed-page-route.test.ts
  tests/integration/incident-feed-ui.test.ts` for the queries and API (order,
  category filter, status filter, pagination, detail without alerts, the
  "Updated" time coming from the newest update and not the row's last write), the
  relative-time wording and the category labels, and `pnpm test` for the
  schema rules.
- Manual check with `pnpm dev` running and some seeded incidents:
  - Open `/incident_feed` and confirm newest-first order and relative labels.
  - Save an address on the map, open the feed: the pill names it. Save with
    "Use my location" somewhere else: it reads "Your saved location" (at
    the address just saved, it still names that address).
  - With more than 50 matching incidents, use "Load more" and confirm up to
    50 additional cards appear; refresh and confirm the loaded depth remains.
  - Search by a word in a title, description and address, including an
    incident beyond the first page; combine a search with a category and
    verify pagination, refresh, clearing, and the no-results message.
  - Open a search result and return to the feed; confirm the search and
    category remain selected. Use the search field and its clear control
    using only the keyboard.
  - Click "Fire", reload the page, and confirm the filter persists in the URL,
    that the Fire chip is selected, the count bar matches the displayed cards,
    and chip counts reflect the unfiltered first 50 incidents.
  - Create an incident, wait up to 60 seconds without touching the page, and
    confirm it appears.
  - Stop the database and press "Refresh": only the list region shows the
    retry card.
  - Keyboard only: Tab reaches each category chip, "Clear", each card and
    "Load more"; Enter activates them, and every stop shows a visible outline.
  - Open an incident with updates: confirm the newest is at the top with the
    accent dot, and that the back control returns to the filter you came from.
  - Keyboard only on the detail view: Tab reaches the back control and "Go",
    each with a visible outline; confirm the back control is announced as
    "Back to feed" and not as an arrow, and that the distance tile is not a
    stop.

## Constraints & decisions
- **"Updated" reads the timeline, not `updatedAt`.** Prisma moves a row's
  `updatedAt` on every write, and background work writes to incidents all
  the time: the AI summary worker records each attempt, and ingestion
  rewrites an alert whose source edited it. Dated from `updatedAt`, cards
  read "Updated 2 mins ago" with nothing new on the detail page. The newest
  update's time is read with the page, from the updates table's
  `(incidentId, createdAt)` index.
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
- The feed fetches at most 50 incidents per page rather than loading all
  active incidents at once. The home map independently remains limited to the
  newest 50 feed incidents.
- Search runs against the incident data before pagination; searching only
  loaded cards would hide matching incidents on later pages. It matches stored
  title, description and address, not generated summaries or source labels.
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
- Some MTA alerts have no single known affected stop. They remain readable in
  the feed and detail view, while the map omits them rather than inventing a
  coordinate; see [incident-map](incident-map.md).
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
