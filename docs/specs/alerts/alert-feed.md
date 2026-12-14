---
type: feature
---
# A user can catch up on the alerts that reached them

## Why
An alert that arrives while the app is closed is, today, gone. A user who was
away from their phone needs one screen that answers "what did I miss, and
when" — the bell in the bottom nav leads there.

## Where it lives
- `apps/web/app/alerts/page.tsx` — the route, its identity check and the
  feed's boundaries
- `apps/web/app/alerts/alerts-feed-section.tsx` — reads the feed on the
  server; its loading skeleton
- `packages/domain/src/queries/alerts.ts` — `listAlertFeed(userId, now)`, the
  user-scoped query
- `apps/web/app/alerts/alerts-panel.tsx` — window selection and paging
- `apps/web/app/alerts/alerts-feed.tsx` — the row card
- `apps/web/app/alerts/relative-time.ts` — `relativeTime`, pure
- `apps/web/app/alerts/relative-time-label.tsx` — the client component that
  keeps each row's "8m ago" current
- `apps/web/app/alerts/alert-type-icon.tsx` — one glyph per emergency type
- `apps/web/app/alerts/alert-feed-item.ts` — `AlertFeedItem`, the one shape
  every component reads
- `apps/web/app/globals.css` — the `--color-alert-*` severity tokens
- `apps/web/components/bottom-nav.tsx` — the bell that links here

## Behavior
- `/alerts` renders the alerts that reached the current user, newest first:
  the `AlertLog` rows whose `userId` is theirs, each with its parent `Alert`.
  Logs addressed to emergency contacts or to other users are never read.
- The query returns the last **7 days** (the widest window), at most **200**
  rows.
- A row's type is its incident's category (`UNCATEGORIZED` reads `OTHER`); an
  alert with no incident is `SOS`. Arrival time is `AlertLog.sentAt`.
- The page opens with its title block: an eyebrow, the heading `Alerts.`,
  and a line saying what the screen is for. The push-notification control
  ([nearby-incident-push](nearby-incident-push.md)) sits beside that title,
  on the page rather than inside the feed's card.
- The feed loads behind its own skeleton. If its read fails, only the feed is
  replaced, by a card whose **Try again** fetches it again. The push control
  sits outside both and stays usable.
- The acting user comes from the identity seam (see [auth](../auth.md)). A
  visitor with no session, or one whose session has expired, is redirected to
  `/` where signing in happens — the screen is never served signed-out, and no
  user id is read from the URL or the client.
- The screen is `force-dynamic`: it is never served from a cached render.
- The feed is one card: a head naming the list (`Latest nearby`), the count
  of alerts in the selected window, and the window switch; then the rows;
  then the paging button in a foot. The count is of the whole window, so
  paging never changes it.
- A time window narrows the list. Two windows exist: **24 hours** (the
  default) and **7 days**. An alert appears only when it arrived at or after
  the window's cutoff.
- At most **5** alerts are rendered at once. When the selected window holds
  more, a button offers the next 5 and appends them in place. The button
  states how many it will add and disappears once the window is exhausted.
- Switching windows re-filters the list and returns paging to the first 5, so
  a count is never carried across a differently sized list. The switch says
  how many alerts the new window holds, or that it holds none, in a status
  line that is on the page from the first render.
- Pressing the paging button moves focus to the first row it added, so focus
  is never lost when the button disappears with the last page.
- A window holding no alerts says so in words naming that window, rather than
  rendering an empty list.
- Rows are flush and separated by a hairline, as one list inside the card,
  not as separate cards. A row shows the title, the body in full, and a chip
  naming the emergency type with that type's glyph; severity and arrival
  time sit in a right-hand column beside the title, and lead the row on a
  phone, where there is one column. Underscores in a type read as spaces
  (`SEVERE_WEATHER` → `Severe weather`).
- Arrival time is relative: under a minute is `just now`, then `Nm ago`,
  `Nh ago`, and `Nd ago` past 24 hours. The row also carries the exact
  timestamp in a machine-readable `datetime`.
- Severity is a word on the row, `Emergency`, `Critical`, `Warning` or
  `Info`, above the arrival time. Color repeats it: the word is printed in
  that severity's ink and a dot of the same ink precedes it. The color is
  never the only cue, because the hues are too close to tell apart and a
  colour-blind reader cannot separate them.
- Nothing on a row is interactive: the feed is read-only.

## Examples

| State / input | Behavior |
|---|---|
| No session | Redirected to `/`; a cookieless request answers `307` |
| Another user has alerts; this user has none | "No alerts in the last 24 hours." |
| A nearby push for a `FIRE` incident reached this user 8 minutes ago | One row, pill `FIRE`, `8m ago` |
| A `CRITICAL` alert and an `EMERGENCY` alert, viewed in grayscale | Each row still says its level in words, `Critical` and `Emergency`, above its time |
| Default window, 5 alerts within 24h | 5 rows, newest first, no paging button |
| Default window, 9 alerts within 24h | 5 rows and a button offering 4 more |
| That button is pressed | The remaining 4 append; the button disappears |
| Switch to 7 days with 9 alerts shown | List re-filters and returns to 5 rows |
| No alerts in the last 24 hours | "No alerts in the last 24 hours." |
| Alert arrived 8 minutes ago | `8m ago` |
| Alert arrived 3 hours ago | `3h ago` |
| Alert arrived 2 days ago, 7-day window | `2d ago` |
| Alert arrived 9 days ago, 7-day window | Not shown |
| Alert of type `TRAFFIC_HAZARD` | Chip reads `Traffic hazard`, cone glyph |

## Verify
- `pnpm typecheck` and `pnpm test` pass.
- `tests/integration/alert-feed-query.test.ts`: ownership, the 7-day cut and
  the type mapping.
- `curl -s -o /dev/null -w "%{http_code}" localhost:3000/alerts` with no
  session cookie returns `307`, with `pnpm dev` running.
- `grep -rE '\[#[0-9a-fA-F]{3,8}\]' apps/web/app/alerts` returns nothing — the
  severity colors are tokens, not literals
  ([design-system](../design-system.md)). The same grep over all of
  `apps/web/app` still reports `incident_feed/`, which predates the token
  table and is not this feature's to fix.
- **Keyboard pass.** Tab through `/alerts` from the top: the **Push** switch
  beside the title, the window switch's two buttons, the paging button, then the nav. Every stop shows a visible
  outline, and the rows themselves take no focus because nothing on them acts.
- **Window drill.**
  1. Setup: get two alerts for your user (run the
     [nearby-incident-push](nearby-incident-push.md) drill twice). In Prisma
     Studio, set one `AlertLog.sentAt` to between one and seven days ago,
     so the alerts fall on both sides of the 24-hour cut.
  2. Switch to 7 days and back: the list grows and shrinks, and paging
     returns to 5 each time.
- **Clock drill.** Load `/alerts` and watch the console through hydration:
  no mismatch warning. Leave the page open past a minute boundary and the
  newest row's label advances on its own without a reload.

## Constraints & decisions
- **The page reads the database directly**, through `listAlertFeed` in
  `packages/domain`, not through a route: it is a server component, and no
  other client needs the feed yet. Every component is written against the
  `AlertFeedItem` type alone, and the query's return type is checked against
  it in `page.tsx`.
- **The query is capped at 200 rows.** The browser filters and pages within
  them. A user with more than 200 alerts in seven days sees the newest 200.
- **The relative label is rendered twice from one instant, then corrected.**
  `page.tsx` takes a single `new Date()` and passes it to the window filter
  and to every row. Because the label is a pure function of the row's
  timestamp and that instant, the server's HTML and React's first client
  render are computed from identical inputs and cannot disagree — the
  hydration mismatch that a live `Date()` on each side would produce never
  arises, and no `suppressHydrationWarning` is needed. `RelativeTime` then
  recomputes against the browser's clock on mount and every 30 seconds, which
  is what the server instant alone cannot do: a page left open overnight would
  otherwise still claim every alert arrived minutes ago. A visitor without
  JavaScript keeps the label as rendered.
- **The query's seven days count from that same instant**, so the server's
  cut and the window filter agree.
- **Windowing and paging happen in the browser**, over the capped array
  already sent to the client. Alerts past the 200 newest are not reachable
  from this screen. Reaching them needs server-side pagination, which does
  not exist. [nearby-and-detail](../incidents/nearby-and-detail.md)
  deliberately has no pagination at all, so a cursor here would be a new
  pattern and a decision, not a default.
- **Severity uses the `--color-alert-*` hues**, which are the one standing
  exception to the single-hue palette, named in
  [design-system](../design-system.md). Each exists at two depths: the pale
  fill, and an `-ink` that clears 4.5:1 on a white row. The pale set is 2:1
  at best and can only ever fill; the ink carries the dot and the word. Two
  depths of one hue is not a new hue, the way `rel-tint` and `rel-deep` are
  one. The inks match `SEVERITY_PIN` on the incident map, so one event is the
  same color wherever it is drawn. Severity is printed as a word rather than
  left to the color, because screen-reader-only text would leave sighted
  colour-blind readers with only the hue.
- **The card is flat inside one glowing edge.** The page's depth is the
  panel's border, inset highlight and glow; rows are flush and divided, the
  house list pattern in [design-system](../design-system.md). Rows were
  separate cards, each with its own severity border and glow: at phone width
  that read as a stack of unrelated objects, and at desktop width each glow
  became a wide smear. The severity hue moved to the dot and the word, which
  is where it is read rather than felt.
- **Body text is never truncated.** Clamping would compact the rows, but with
  no alert detail view there would be no way to read the rest, and a safety
  alert that is half-readable is worse than a longer row.
- **The two windows are fixed** at one day and seven days. A custom range is a
  change to this spec.

## Out of scope
- `GET /api/v1/alerts` — no spec yet. The page reads the user-scoped query
  directly.
- The short "Your alerts" strip on the home page, which reuses this feed's row
  — no spec yet.
- Marking an alert read or dismissing one. `AlertLog.readAt` exists and is
  never written.
- Delivering alerts. A push about a new incident nearby is
  [nearby-incident-push](nearby-incident-push.md); raising an SOS is
  [trigger-sos](trigger-sos.md), and its SMS delivery has no spec yet.
- An alert detail view.
- Deriving an alert's title and body from CAD codes rather than storing them
  as written — no spec yet.
- The `/incidents` route the nav's Feed tab points at, which does not exist.
