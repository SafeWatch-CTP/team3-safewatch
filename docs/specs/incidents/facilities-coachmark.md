---
type: feature
---
# The map introduces its facilities control once per session

## Why
The facility control on the map is three coloured symbols and nothing else. A
user who has never pressed it has no way to know it reveals police, fire and
emergency departments nearby, so the layer goes unfound. On the first view of
the map in a browser session, a short dialog names the control and points at
it. Dismissing it is one tap anywhere, and the map is usable again
immediately; it does not come back for the rest of the session.

## Where it lives
- `apps/web/app/_components/facilities-coachmark.tsx`: the dialog, its
  open-once-per-session rule, and the dismissal
- `apps/web/app/_components/map-screen.tsx`: renders the dialog over the map
- `apps/web/app/_components/recent-addresses.ts`: `AddressStorage`, the
  storage shape a test can fake, already used by the recent-address list
- `apps/web/app/globals.css`: the entrance animation

## Behavior
**When it opens**
- The first time the home map renders in a browser session, the dialog opens
  by itself. "Session" is one browser tab's lifetime: `sessionStorage`.
- On every later render in that session — a reload, a return from the Feed
  tab — it does not open.
- Opening a new tab, or coming back after closing the browser, is a new
  session, so it opens again.
- It opens only on the home map. No other screen shows it.
- When `sessionStorage` is unavailable (private mode in some browsers, or a
  blocked storage policy), the dialog opens and dismissal still works for
  that render; nothing throws and the map is unaffected.

**What it says**
- A heading, "Nearby facilities", and one line of body text: "Tap here to see
  police, fire and emergency departments near you."
- A close button whose accessible name is "Close", placed top right.
- It sits directly above the facility switch in the bottom-left corner, with a
  pointer aimed down at it, so the control it describes is the one the eye
  lands on next. The placement is the same at every width.

**Dismissing it, and the map afterwards**
- The close button, Escape, and a touch or click anywhere outside the
  bubble all close it, including a finger that lands on the map and starts
  to drag. Any of the three records the dismissal for the session.
- The map behind is not dimmed. The backdrop is transparent, so the map stays
  fully visible while the hint is open.
- Once closed, the map is fully interactive again: pan, zoom, the pins, the
  location panel, and the facility control itself.
- It is a modal `<dialog>` opened with `showModal()`, so while it is open the
  map behind is inert and the page cannot be scrolled past it, per the modal
  contract in [design-system](../design-system.md).
- Focus moves to the dialog when it opens and returns to the map when it
  closes, so a keyboard user is never left on an inert element.

## Examples

| State / input | Behavior |
|---|---|
| First load of the home map in a new tab | The dialog opens by itself over the map |
| Reload that tab | No dialog; the map is as it was |
| Go to the Feed tab and back to home | No dialog |
| Close the tab, open the app again | A new session, so the dialog opens |
| Press the close button | Dialog closes; the map is interactive and the facility control works |
| Press Escape | Same as the close button, dismissal recorded |
| Click the map behind the dialog | Dialog closes; that click does not also pan the map or open a pin |
| Put a finger on the map and drag | Dialog closes on the first touch; that drag does not pan the map |
| Tab while it is open | Focus stays inside the dialog; it cannot reach the map's controls |
| `sessionStorage` throws (private mode) | The dialog opens and closes normally; no error reaches the user |
| Reduced motion is on | The dialog appears without the entrance transition |

## Verify
- `pnpm vitest run tests/unit/facilities-coachmark.test.ts`: the
  once-per-session rule against a fake storage — opens when unmarked, stays
  shut when marked, and opens (without throwing) when the storage handle
  fails.
- With `pnpm dev` running, at `http://localhost:3000`:
  - Open a new tab: the dialog is there. Reload: it is not. Close the tab and
    reopen the app: it is back.
  - Click the map behind it: it closes, and the map did not pan under the
    click. On a phone, start dragging the map instead: it closes on the
    first touch.
  - **Keyboard only:** with the dialog open, Tab repeatedly and confirm focus
    never leaves it; press Escape and confirm focus lands back on the map and
    the map's own arrow-key panning works.
  - **Screen reader:** confirm it is announced as a dialog and the heading is
    read.
  - Turn on Reduce Motion and reopen in a new tab: it appears without
    animating.

## Constraints & decisions
- Once per session, not once per user. A user who dismissed it a month ago
  and has still never pressed the control is worth one more line of text; a
  user who sees it on every single page load learns to click it away without
  reading. `sessionStorage` is the middle of those two and needs no server
  state.
- The dismissal is browser state, not user state. It is deliberately not
  saved to the database: it is not worth a column, a migration, and a write
  on every first view, and being wrong about it costs the user one tap.
- A modal, so the map behind is inert while it is open. That is the stated
  contract for dialogs in [design-system](../design-system.md), and it is
  what makes "click anywhere to carry on" safe: the click that dismisses the
  dialog cannot also drag the map or open an incident pin.
- Dismissal listens for `pointerdown`, not `click`. A finger that lands on
  the map and starts to pan never produces a click, so a click listener left
  the hint open under every drag. The dialog stays mounted once closed,
  because unmounting it mid-touch would hand the rest of that touch to the
  map.
- No dimmed backdrop. The hint is one line about one control, and darkening
  the whole map for it made the screen read as blocked rather than
  annotated.
- The body text says "Tap here", but the control it points at is inert while
  the modal is open, so the first tap dismisses and the second opens the
  layer. This is a known cost of making it modal. The alternative — a
  non-modal bubble whose "here" really is tappable — was considered and
  dropped because a stray click would then both dismiss the hint and pan the
  map.
- The dialog takes the map chrome's navy (`accent-deep`) rather than the
  light panel surface. It belongs to the same layer as the zoom and facility
  controls it describes, and a white panel there would read as part of the
  location panel above it.

## Out of scope
- What the facility control itself does: see
  [nearby-emergency-services](../location/nearby-emergency-services.md) and
  [incident-map](./incident-map.md).
- Any other first-run guidance — a tour, hints on the Feed or Contacts tabs,
  a "what's new" notice: no spec covers them, and this one deliberately
  introduces one control rather than becoming a tour framework.
- Guidance for the user's own location pin: see
  [location-on-map](../location/location-on-map.md).
- Remembering the dismissal across sessions or devices: see the decision
  above; no spec covers per-user UI state.
