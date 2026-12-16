---
type: feature
---
# A user can catch up on the alerts that reached them

## Why
An alert that arrives while the app is closed is, today, gone. A user who was
away from their phone needs one screen that answers "what did I miss, and
when" — the bell in the bottom nav leads there. A feed that only ever grows
answers that once: the second visit cannot tell what is new from what was
already handled, so an alert stays in the inbox until the user says
otherwise.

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
- `apps/web/app/alerts/alert-state.ts` — which view an alert belongs to, the
  buttons a row offers, and the distance label; pure
- `apps/web/app/api/v1/alerts/[id]/state/route.ts` — `PUT`, moving one of the
  caller's own alerts between views
- `packages/db/prisma/schema/alerts.prisma` — `AlertLog.readAt`,
  `dismissedAt` and `distanceMeters`
- `packages/nearby-push/src/matcher.ts` — records the recipient's distance
  when the alert is raised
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
  of alerts in the selected window, and the window switch; then the three
  views; then the rows; then the paging button in a foot. The count is of
  the whole window, so paging never changes it.
- An alert sits in exactly one of three **views**: **Inbox**, **Read** or
  **Dismissed**. The view is derived from two timestamps, never stored as a
  status: dismissed if `dismissedAt` is set, else read if `readAt` is set,
  else inbox. Dismissing takes precedence, so clearing an alert that was
  already read is one action, not two.
- The three views are a tablist, each tab carrying the count of its view
  within the selected window. Switching views returns paging to the first
  rows; the window switch and the view are independent filters.
- A row offers only the moves it does not already hold: **Read** and
  **Dismiss** from the inbox, **Unread** and **Dismiss** from read,
  **Restore** from dismissed. Each button names the alert it acts on for a
  screen reader.
- A move is shown at once and then confirmed: the row leaves its view before
  the request returns, the server's answer replaces the guess, and a request
  that fails puts the row back and says so. The alert's buttons are disabled
  while its own move is in flight.
- Dismissing does not clear `readAt`, so **Restore** returns an alert to
  whichever view it came from. Returning one to the inbox clears both
  timestamps.
- Moving an alert to the state it already holds succeeds and changes nothing
  the user can see, so a double tap or a retried request is never an error.
- An alert is only ever moved by its owner. The id in the path is an
  `AlertLog` id — one user's copy — and ownership is part of the update's
  `WHERE`, so another user's alert answers **404**, the same as an id that
  does not exist.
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
  not as separate cards. A row shows the title, the body in full, how far
  away the incident was, and a chip naming the emergency type with that
  type's glyph; severity and arrival time sit in a right-hand column beside
  the title, and lead the row on a phone, where there is one column.
  Underscores in a type read as spaces (`SEVERE_WEATHER` → `Severe weather`).
- Distance reads `1.4 mi away`, and `under 0.1 mi away` below a tenth of a
  mile — the same words the push notification used. It is the distance
  recorded when the alert was raised, in `AlertLog.distanceMeters`, not a
  distance measured from where the user is now. A row with no recorded
  distance prints no distance line: an SOS has no incident, and rows written
  before the column existed never recorded one.
- Arrival time is relative: under a minute is `just now`, then `Nm ago`,
  `Nh ago`, and `Nd ago` past 24 hours. The row also carries the exact
  timestamp in a machine-readable `datetime`.
- Severity is a word on the row, `Emergency`, `Critical`, `Warning` or
  `Info`, above the arrival time. Color repeats it: the word is printed in
  that severity's ink and a dot of the same ink precedes it. The color is
  never the only cue, because the hues are too close to tell apart and a
  colour-blind reader cannot separate them.
- A row's only controls are its move buttons. The alert itself does not open:
  there is no detail view.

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
| A new alert arrives | It is in Inbox; Read and Dismissed are unchanged |
| **Read** on an inbox alert | It leaves Inbox for Read; both counts change |
| **Dismiss** on an alert already read | It moves to Dismissed; `readAt` is kept |
| **Restore** on that alert | It returns to Read, not to Inbox |
| **Unread** on a read alert | It returns to Inbox; both timestamps are cleared |
| **Read** twice on the same alert | `200` both times; it stays in Read |
| Another user's alert id is sent to the state route | `404 NOT_FOUND` |
| An `AlertLog` id addressed to an emergency contact | `404 NOT_FOUND`: it is not the user's copy |
| The move request fails | The row returns to its view and the page says it didn't save |
| An alert raised 2253 m away | The row reads `1.4 mi away` |
| An alert raised 60 m away | The row reads `under 0.1 mi away` |
| An SOS, which has no incident | No distance line on the row |
| A `TRAFFIC_HAZARD` alert from before `distanceMeters` existed | No distance line; the row is otherwise unchanged |

## Verify
- `pnpm typecheck` and `pnpm test` pass.
- `tests/integration/alert-feed-query.test.ts`: ownership, the 7-day cut, the
  type mapping, the recorded distance, and every `setAlertState` move,
  including the two that must answer `null` (another user's alert, and a log
  addressed to an emergency contact).
- `tests/unit/alert-state.test.ts`: which view each pair of timestamps lands
  in, the buttons each view offers, and the distance label's rounding.
- `curl -s -o /dev/null -w "%{http_code}" localhost:3000/alerts` with no
  session cookie returns `307`, with `pnpm dev` running.
- `grep -rE '\[#[0-9a-fA-F]{3,8}\]' apps/web/app/alerts` returns nothing — the
  severity colors are tokens, not literals
  ([design-system](../design-system.md)). The same grep over all of
  `apps/web/app` still reports `incident_feed/`, which predates the token
  table and is not this feature's to fix.
- **Keyboard pass.** Tab through `/alerts` from the top: the **Push** switch
  beside the title, the window switch's two buttons, the three view tabs,
  then each row's move buttons in order, then the paging button, then the
  nav. Every stop shows a visible outline. The rows themselves take no focus
  except when the paging button hands it to one.
- **Move drill.** With at least one alert in the inbox: press **Read**. The
  row leaves immediately, both tab counts change, and the screen reader
  announcement says where it went. Reload: it is still in **Read**, so the
  move was saved and not only shown. Press **Dismiss** there, then
  **Restore** from **Dismissed**, and confirm it comes back to **Read**
  rather than to **Inbox**.
- **Ownership drill.** With `pnpm dev` running and a session cookie, take an
  `AlertLog` id belonging to another user and
  `curl -X PUT localhost:3000/api/v1/alerts/<id>/state -H 'Origin: http://localhost:3000' -H 'Content-Type: application/json' -d '{"state":"read"}'`.
  Without the `Origin` header it answers `403 FORBIDDEN` instead
  ([ADR-0025](../../adr/0025-writes-prove-their-origin.md)).
  It answers `404` with `{ error: { code, message } }`, and the row is
  unchanged in the database.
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
- **The view is derived from timestamps, not stored as a status.** Two
  nullable columns already carry when something happened; a third column
  naming where it sits could disagree with them. Precedence settles the one
  ambiguous pair: an alert with both timestamps is dismissed, because the
  user's last act was to clear it.
- **Moving an alert is a route, not a server action.** Every other mutation
  in the app is a `/api/v1` route the client calls, and the feed is already
  a client component for its windowing. The route takes an `AlertLog` id,
  never an `Alert` id: an `Alert` can reach many people, and one of them
  marking it read must not mark it read for everyone.
- **The move is shown before it is saved.** A list the user is clearing has
  to answer immediately, and the request is a single small write. The guess
  is laid over the server's rows rather than replacing them, so the refresh
  that follows is what the user ends up looking at, and a failure puts the
  row back rather than leaving the feed lying.
- **Distance is recorded, not computed.** `AlertLog.distanceMeters` is
  written by the matcher when the alert is raised, because it cannot be
  recovered later: the user's saved location moves and the incident's does
  not, so a distance computed at render time would answer a question nobody
  asked. It is on `AlertLog` rather than `Alert` because one incident
  reaches several people at several distances. The label is duplicated from
  `formatMiles` in `packages/nearby-push` rather than imported, because the
  feed is in the client bundle and that package is not.

## Out of scope
- `GET /api/v1/alerts` — no spec yet. The page reads the user-scoped query
  directly.
- The short "Your alerts" strip on the home page, which reuses this feed's row
  — no spec yet.
- Delivering alerts. A push about a new incident nearby is
  [nearby-incident-push](nearby-incident-push.md); raising an SOS is
  [trigger-sos](trigger-sos.md), and its SMS delivery has no spec yet.
- An alert detail view.
- A count on the nav's bell. The inbox count exists on this screen only.
- Clearing or reading every alert at once; each one is moved on its own.
- Writing an `AlertLog` for a nearby incident when the user has no push
  subscription. Today a row is only written when a push is about to be sent
  (`packages/nearby-push/src/matcher.ts`), so an unsubscribed user's feed
  stays empty however near the incident was.
- Deriving an alert's title and body from CAD codes rather than storing them
  as written — no spec yet.
- The `/incidents` route the nav's Feed tab points at, which does not exist.
