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
- `packages/domain/src/queries/alerts.ts` (`SOS_COOLDOWN_MS`, the cooldown read)
- `packages/domain/src/zod_schemas/alerts.ts` (`SosRecentlyTriggeredError`)
- `apps/web/app/api/v1/alerts/route.ts` (maps the new error to 409)

## Behavior

### The tile
- The dial's fourth tile reads `Alert contacts` and is a button. It no longer navigates; the contacts page stays reachable from the bottom nav ([contact-management](../contact-management.md)).
- The tile has four states: **idle**, **armed**, **sending**, **settled**.
- A first activation arms it: the tile reads `Tap again to send` and returns to idle after `ARM_TIMEOUT_MS` (4 seconds) with nothing sent. A single stray press never alerts anyone.
- A second activation while armed sends. The tile reads `Sending…` and is disabled until the request settles, so a double tap cannot start two requests.
- Sending asks the browser for the device location first, then POSTs those coordinates to `/api/v1/alerts`. No message is sent; the body is the coordinates only.
- The outcome is written into the dial as one line of text, in an `aria-live="polite"` region so a screen reader announces it: the number
  of contacts alerted on success, or a specific reason on failure. The dial stays open; only `Cancel` closes it.
- Closing the dial returns the tile to idle. An armed tile is never armed when the dial next opens.
- Every failure resolves to a sentence a user can act on, not a generic error. Location refused, no contacts saved, signed out, offline, and a request that never answers are distinct messages.
- `sos-request.ts` bounds the request at `SOS_TIMEOUT_MS` (10 seconds) and resolves every outcome, a request that never answers included, so the tile cannot be left reading `Sending…` forever.
- The location lookup uses `getDeviceLocation`'s 10-second default. Without a fix no SOS is sent, because the route requires coordinates.
- The EMS, Police and Fire tiles are unchanged and still dial 911.

### The cooldown
- `triggerSosAlert` reads, inside its existing transaction and before any write, whether the current user already triggered an SOS within
  `SOS_COOLDOWN_MS` (60 seconds). If one exists it throws `SosRecentlyTriggeredError` and nothing is written.
- That read is scoped to the acting user through the alert's logs and their owning contact. Another user's recent SOS never blocks this user's.
- The route maps the error to `409` with code `SOS_RECENTLY_TRIGGERED`, in the one error shape ([web.md](../web.md)). The tile shows that the contacts were already alerted, which is true, rather than an error.
- The cooldown binds every caller of the route, not just the dial, because it lives in the query. One SOS per user per minute is the contract on alerts written and emails sent.
- The cooldown is checked before the contact-list check, so a user in the window gets `409 SOS_RECENTLY_TRIGGERED` whether or not they have contacts.
- Everything downstream is unchanged: the created alert, its `PENDING` logs, the queued job and the worker's send all behave as
[trigger-sos](trigger-sos.md) and [sos-email](sos-email.md) describe.

## Examples

| State / input | Behavior |
|---|---|
| Idle tile activated once | Reads `Tap again to send`; no request made |
| Armed tile left alone for 4 seconds | Returns to idle; no request made |
| Armed tile activated again, user has 2 contacts | 201; dial reads that 2 contacts were alerted |
| Tile activated twice more, 10 seconds later | 409 `SOS_RECENTLY_TRIGGERED`; no second alert, no second email |
| The same two taps 61 seconds later | 201; a second alert is written |
| Another user triggers during this user's window | 201; one user's cooldown never blocks another's |
| Location permission denied | Nothing is POSTed; dial says location is needed and how to allow it |
| User has 0 contacts | 409 `NO_EMERGENCY_CONTACTS`; dial says to add a contact first |
| Server unreachable | Dial says the connection failed and to try again; tile returns to idle |
| Request still open at 10 seconds | Dial says the server took too long; tile returns to idle |

## Verify
- Run `pnpm vitest run tests/integration/sos-trigger.test.ts
  tests/unit/sos-request.test.ts tests/unit/sos-arming.test.ts`.
- Manual drill with `pnpm dev` running, signed in, with one contact that has an email address: open the dial, tap `Alert contacts` once and confirm nothing is sent, wait 4 seconds and confirm it disarms. Tap twice and confirm the dial reports the contact count and that one `AlertLog` row per contact reaches `SENT`. Tap twice again immediately and confirm the dial says the contacts were already alerted and that no second `Alert` row exists.
- Keyboard-only pass: tab to the tile, press Enter twice, same result; the outcome line is announced.
- Denied-location drill: refuse the browser's location prompt and confirm the dial explains it instead of failing silently.

## Constraints & decisions
- Arming is two taps on one tile rather than a separate confirm dialog, because the dial is already a modal and a second modal on top of it costs a user in distress more than it protects them.
- The cooldown is a 60-second window rather than one-active-SOS-per-user. Nothing in the app resolves or cancels an alert, so an active-alert rule would brick the tile forever after the first use. Resolving an SOS has no spec yet; the day it does, this rule is worth revisiting.
- The cooldown rejects with `409` rather than `429`. [web.md](../web.md) is an infrastructure spec and sanctions no `429`; reaching for one would be an ADR, not a route change. `409` also reads correctly: the request conflicts with an SOS that already exists.
- The `409` body carries only `code` and `message`, per the one error shape, so the window length is stated in the message rather than in a `retryAfter` field.
- The cooldown is a read inside the transaction, not a lock. Two requests from the same user that overlap within milliseconds can both pass it and write two alerts. The tile's disabled state prevents the realistic case and the window prevents the repeated one; making it airtight needs a per-user lock or a uniquely-keyed cooldown row, which is a decision for the day a user is proven to lose by it.
- No SOS is sent without coordinates, because `triggerSosAlertSchema` requires `latitude` and `longitude`. A user who refuses the location
 permission therefore cannot alert their contacts from the dial at all. That is a real gap, kept because an SOS whose body reads "location
  unknown" is a schema and validation change, not a button change.
- The tile's rules live in `sos-arming.ts` rather than in the component,
  because the test setup runs in node with no DOM: logic left inside a
  component here can only be drilled by hand, not tested.
- Deleting every emergency contact clears the cooldown early, because the
  window is read through the alert's logs and those cascade away with the
  contact. Deleting the whole contact list to re-send a minute sooner is a
  worse outcome for the user than the cooldown it bypasses, so nothing
  guards it.
- The tile sends no `message`. Typing under stress is the thing this behavior exists to avoid; the route's optional `message` stays for
  callers that have one.

## Out of scope
- Recording the SOS and emailing contacts — already specified in [trigger-sos](trigger-sos.md) and [sos-email](sos-email.md).
- Cancelling or resolving an SOS after it is sent, and showing a user their own SOS history. No spec yet.
- An SOS without coordinates, and live location streaming while an SOS is active. No spec yet.
- Rate limiting any other route. This cooldown is specific to the SOS query; there is no shared limiter.
- Managing the contact list — see [contact-management](../contact-management.md).
