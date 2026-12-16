---
type: feature
---
# The SOS dial's contacts tile alerts the user's emergency contacts

## Why
A user in danger needs one reachable control that tells every person on their emergency-contact list where they are. The dial already offers 911; until this behavior exists, the only way to alert the contact list is a hand-written HTTP request. Alerting contacts is also the one dial action that cannot be undone, so it asks for a second tap before it fires.

## Where it lives
- `apps/web/components/sos-button.tsx` (the dial and its tile states)
- `apps/web/app/_components/sos-request.ts` (the one browser call to the route)
- `apps/web/app/_components/sos-arming.ts` (what each tap means, and the dial's copy)
- `apps/web/app/_components/device-location.ts` (`getDeviceLocation`, shared)
- `packages/domain/src/queries/alerts.ts` (`triggerSosAlert`)
- `apps/web/app/api/v1/alerts/route.ts` (maps a refused SOS to 409)

## Behavior

### The tile
- The dial's fourth tile reads `Alert contacts` and is a button. It no longer navigates; the contacts page stays reachable from the bottom nav ([contact-management](../contact-management.md)).
- Sending is three of the tile's six states: **idle**, **armed**, **sending**. The other three belong to resolving an SOS once one is active ([sos-resolve](sos-resolve.md)).
- A first activation arms it: the tile reads `Tap again to send` and returns to idle after `ARM_TIMEOUT_MS` (4 seconds) with nothing sent. A single stray press never alerts anyone. A screen reader also hears "Armed. Tap again within 4 seconds to send your SOS." when it arms and "SOS not sent." when it disarms on its own, from a hidden status line: renaming the focused tile alone is not always spoken.
- A second activation while armed sends. The tile reads `Sending…` and ignores presses (`aria-disabled`, so it keeps focus) until the request settles, so a double tap cannot start two requests.
- Sending asks the browser for the device location first, then POSTs those coordinates to `/api/v1/alerts`. No message is sent; the body is the coordinates only.
- The outcome is written into the dial as one line of text, in an `aria-live="polite"` region so a screen reader announces it: the number
  of contacts alerted on success, or a specific reason on failure. The dial stays open; only `Cancel` closes it.
- The SOS button's and the contacts tile's spoken names start with the
  words printed on them, so a voice-control user can say what they see: the
  button is `SOS: emergency options`, and the tile's name for each state begins with its label
  (`Alert contacts. Sends your emergency contacts an SOS; takes two taps.`,
  `Tap again to send…`, `Mark safe. Resolves your active SOS.`).
- Opening the dial moves focus to its `Emergency` heading, not to the
  first tile. The first tile is a `tel:` link to 911, so focus there would
  put a call one stray double-tap or Enter away. From the heading, a screen
  reader or Tab moves on to the tiles in reading order.
- Opening or closing the dial returns the tile to idle and clears the outcome line. An armed tile is never already armed when the dial next opens, and a request the user walked away from never leaves its line waiting in the next emergency. A request that settles after the dial has been closed or reopened is dropped: it does not change the tile or write a line in the new opening.
- Every failure resolves to a sentence a user can act on, not a generic error. Location refused, no contacts saved, signed out, offline, and a request that never answers are distinct messages.
- `sos-request.ts` bounds the request at `SOS_TIMEOUT_MS` (10 seconds) and resolves every outcome, a request that never answers included, so the tile cannot be left reading `Sending…` forever.
- The location lookup uses `getDeviceLocation`'s 10-second default. Without a fix no SOS is sent, because the route requires coordinates.
- The EMS, Police and Fire tiles are unchanged and still dial 911.

### Refusing a second SOS
- One SOS per user at a time: while the user has an unresolved SOS,
  `triggerSosAlert` writes nothing and the route answers `409`
  `SOS_ALREADY_ACTIVE`. The rule, and how a user clears it, belong to
  [sos-resolve](sos-resolve.md).
- Everything downstream is unchanged: the created alert, its `PENDING`
  logs, the queued job and the worker's send all behave as
  [trigger-sos](trigger-sos.md) and [sos-email](sos-email.md) describe.

## Examples

| State / input | Behavior |
|---|---|
| Dial opened with Enter on the SOS button | Focus is on the `Emergency` heading; pressing Enter again places no call |
| Dial opened with VoiceOver or TalkBack | The heading `Emergency` is read first; the next swipe reaches `Call EMS` |
| Idle tile activated once | Reads `Tap again to send`; no request made |
| Armed tile left alone for 4 seconds | Returns to idle; no request made |
| Armed tile activated again, user has 2 contacts | 201; dial reads that 2 contacts were alerted |
| Tile activated twice more while that SOS is unresolved | 409 `SOS_ALREADY_ACTIVE`; no second alert, no second email |
| The same two taps after marking safe | 201; a second alert is written |
| Another user triggers meanwhile | 201; one user's active SOS never blocks another's |
| Location permission denied | Nothing is POSTed; dial says location is needed and how to allow it |
| User has 0 contacts | 409 `NO_EMERGENCY_CONTACTS`; dial says to add a contact first |
| Server unreachable | Dial says the connection failed and to try again; tile returns to idle |
| Request still open at 10 seconds | Dial says the server took too long; tile returns to idle |

## Verify
- Run `pnpm vitest run tests/integration/sos-trigger.test.ts
  tests/integration/sos-resolve.test.ts tests/unit/sos-request.test.ts
  tests/unit/sos-arming.test.ts`.
- Manual drill with `pnpm dev` running, signed in, with one contact that has an email address: open the dial, tap `Alert contacts` once and confirm nothing is sent, wait 4 seconds and confirm it disarms. Tap twice and confirm the dial reports the contact count and that one `AlertLog` row per contact reaches `SENT`. Tap twice again immediately and confirm the dial says an SOS is already active and that no second `Alert` row exists.
- Keyboard-only pass: open the dial with Enter and confirm focus is on the
  `Emergency` heading with its outline showing, and that a second Enter
  dials nothing. Tab to the tile, press Enter twice, same result; the
  outcome line is announced.
- Denied-location drill: refuse the browser's location prompt and confirm the dial explains it instead of failing silently.

## Constraints & decisions
- Arming is two taps on one tile rather than a separate confirm dialog, because the dial is already a modal and a second modal on top of it costs a user in distress more than it protects them.
- A refused SOS answers `409` rather than `429`: the request conflicts with an SOS that already exists, which is one resource, not a rate. [web.md](../web.md) keeps `429` for a stated rate with `Retry-After` ([ADR-0027](../../adr/0027-retired-and-rate-limited-statuses.md)).
- The `409` body carries only `code` and `message`, per the one error shape, so what to do about it is stated in the message rather than in a field of its own.
- No SOS is sent without coordinates, because `triggerSosAlertSchema` requires `latitude` and `longitude`. A user who refuses the location
 permission therefore cannot alert their contacts from the dial at all. That is a real gap, kept because an SOS whose body reads "location
  unknown" is a schema and validation change, not a button change.
- The tile's rules live in `sos-arming.ts` rather than in the component,
  because the test setup runs in node with no DOM: logic left inside a
  component here can only be drilled by hand, not tested.
- Deleting every emergency contact also clears the one-at-a-time rule,
  because an SOS is reached through the alert's logs and those cascade away
  with the contact. Deleting a whole contact list to send a second SOS is a
  worse outcome for the user than the rule it bypasses, so nothing guards it.
- The tile sends no `message`. Typing under stress is the thing this behavior exists to avoid; the route's optional `message` stays for
  callers that have one.

## Out of scope
- Recording the SOS and emailing contacts — already specified in [trigger-sos](trigger-sos.md) and [sos-email](sos-email.md).
- Marking yourself safe, and the one-at-a-time rule it makes possible — see [sos-resolve](sos-resolve.md).
- Showing a user their own SOS history. No spec yet.
- An SOS without coordinates, and live location streaming while an SOS is active. No spec yet.
- Rate limiting any other route. There is no shared limiter.
- Managing the contact list — see [contact-management](../contact-management.md).
