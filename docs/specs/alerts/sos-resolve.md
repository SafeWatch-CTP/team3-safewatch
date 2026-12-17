---
type: feature
---
# A user can mark themselves safe, and only one SOS is active at a time

## Why
A user who pressed SOS and is now safe has no way to say so, and the app has
no way to know. That matters beyond tidiness: while an SOS is unresolved the
app cannot tell a second emergency from a repeat of the first, so the only
de-duplication it can offer is a short time window. Resolving an SOS lets the
stronger rule hold instead: one active SOS per user, cleared by the person who
raised it.

## Where it lives
- `apps/web/app/api/v1/alerts/active/route.ts` (the dial's `GET`)
- `apps/web/app/api/v1/alerts/[id]/resolve/route.ts` (the `PUT`)
- `packages/domain/src/queries/alerts.ts` (`findActiveSosAlert`, `resolveSosAlert`)
- `packages/domain/src/zod_schemas/alerts.ts` (`SosAlreadyActiveError`)
- `apps/web/app/_components/sos-request.ts` (`getActiveSos`, `resolveSos`)
- `apps/web/app/_components/sos-arming.ts` (the tile's states)
- `apps/web/components/sos-button.tsx`

## Behavior

### One active SOS
- `triggerSosAlert` reads, inside its existing transaction and before any
  write, whether the current user already has an SOS with status `ACTIVE`. If
  one exists it throws `SosAlreadyActiveError` and nothing is written.
- The route maps that to `409` with code `SOS_ALREADY_ACTIVE`, in the one
  error shape ([web.md](../web.md)).
- The read is scoped to the acting user through the alert's logs and their
  owning contact. (`Alert.senderId` records the sender too; account deletion
  uses it, this read does not.) Another user's active SOS
  never blocks this user's.
- A user who has marked themselves safe may trigger again at once. There is
  no waiting period: a second SOS after an explicit all-clear is a deliberate
  second alert, not a duplicate of the first.

### Reading the active SOS
- `GET /api/v1/alerts/active` returns `200` with `{ alert: null }` when the
  current user has no active SOS, or `{ alert: { id, body, createdAt } }` when
  they do. Never another user's alert.
- It is the dial's one question on open, and the only reason the dial can
  offer the right action without the user discovering it through a `409`.

### Resolving
- `PUT /api/v1/alerts/[id]/resolve` sets that alert's status to `RESOLVED` and
  returns `200` with the resolved alert.
- Only the acting user's own SOS can be resolved. An id that belongs to
  another user, an id that is not an SOS, and an unknown id are all `404`
  `NOT_FOUND` — never `403`, so the route reveals nothing about what exists
  ([web.md](../web.md)).
- Resolving an alert that is already `RESOLVED` returns `200` and changes
  nothing, so a retried request is safe.
- Resolving writes only the alert's status. Unsent `AlertLog` rows are left to
  the worker, which already settles any log whose alert is not `ACTIVE` as
  `FAILED` with reason `alert RESOLVED` rather than sending it
  ([sos-email](sos-email.md)).
- No email is sent on resolve. Contacts who already received the SOS hear
  nothing more.

### The tile
- Opening the dial asks `GET /api/v1/alerts/active`. While that is in flight
  the tile reads `Checking…` and is disabled.
- With no active SOS the tile is the two-tap `Alert contacts` control
  ([sos-button](sos-button.md)), unchanged.
- A send that succeeds flips the tile to `Mark safe` immediately, without
  asking the server again: the dial stays open after a send, so the way to
  mark yourself safe is the control you just used, in the place you left it.
- With an active SOS the tile reads `Mark safe` and takes one tap. Resolving
  cannot be undone by anyone else and sends nothing, so it does not ask twice.
- A successful resolve puts the tile back to `Alert contacts` and writes one
  line into the dial's live region: the user is marked safe, and their
  contacts were not emailed again.
- If the lookup fails the tile falls back to `Alert contacts`. The server's
  `409 SOS_ALREADY_ACTIVE` still protects the invariant, and its message tells
  the user what happened, so a failed lookup costs a tap rather than
  correctness.

## Examples

| State / input | Behavior |
|---|---|
| No active SOS; two taps | 201; an `ACTIVE` alert with one `PENDING` log per contact |
| Active SOS; two more taps | 409 `SOS_ALREADY_ACTIVE`; no second alert, no second email |
| Active SOS; dial reopened | `GET active` returns it; tile reads `Mark safe` |
| Send succeeds | Dial stays open; tile reads `Mark safe` with no second request |
| `Mark safe` tapped | 200; alert `RESOLVED`; tile reads `Alert contacts` |
| Trigger immediately after resolving | 201; a second alert is written |
| `PUT` another user's alert id | 404 `NOT_FOUND`; nothing changes |
| `PUT` the same id twice | 200 both times; alert stays `RESOLVED` |
| Resolve before the worker's sweep | No email is sent; each `PENDING` log settles `FAILED` with reason `alert RESOLVED` |
| Another user has an active SOS | 201; one user's active SOS never blocks another's |
| `GET active` fails | Tile reads `Alert contacts`; a trigger attempt answers 409 with the reason |

## Verify
- Run `pnpm vitest run tests/integration/sos-trigger.test.ts
  tests/integration/sos-resolve.test.ts tests/unit/sos-arming.test.ts
  tests/unit/sos-request.test.ts`.
- Manual drill with `pnpm dev` running, signed in, with one contact that has
  an email address: trigger an SOS and confirm the contact is emailed. Tap
  twice again and confirm the dial says an SOS is already active and that
  `prisma.alert.count()` is still 1. Close and reopen the dial, confirm the
  tile reads `Mark safe`, tap it, and confirm the alert's status is `RESOLVED`
  and the tile reads `Alert contacts` again. Trigger once more and confirm a
  second alert is written with no wait.
- Stopped-worker drill: stop the worker, trigger an SOS, resolve it before any
  sweep runs, then start the worker and confirm no email arrives and the logs
  read `FAILED` with reason `alert RESOLVED`.
- Keyboard-only pass: tab to the tile, press Enter, confirm `Mark safe`
  resolves and the outcome line is announced.

## Constraints & decisions
- One active SOS per user replaces the time window, because a window cannot
  tell a second emergency from a double press, while an explicit resolve can.
  The window existed only because nothing resolved an alert
  ([sos-button](sos-button.md)).
- `Mark safe` is one tap while `Alert contacts` is two, because the two-tap
  rule exists to protect an action that reaches other people and cannot be
  recalled. Resolving reaches no one.
- Resolving does not email the contacts an all-clear. It would mean a second
  template and a second worker path, and the people most likely to act on an
  SOS are already in contact with the user by then.
- Resolving cannot recall an email. A dispatch round already underway may
  still deliver, because it reads the alert's status before it claims the log.
  The window is one round, and the spec says so rather than implying a
  guarantee the system does not give.
- Resolving writes only the alert's status, rather than settling its logs in
  the same transaction, so there is one place that decides what an unsent log
  becomes. The cost is that a log can sit `PENDING` until the next sweep,
  without ever being sent.
- Resolving is idempotent rather than a `409` on an already-resolved alert,
  because the user's intent is a state, not an event: a retry should succeed.
- An unknown, foreign, or non-SOS id is all one answer, `404`. Telling the
  caller which it was would leak what exists.
- The rule is a read inside the trigger's transaction, not a lock. Two
  requests from one user that overlap within milliseconds can both pass it and
  write two active alerts, and the dial would then offer to resolve only the
  newer one. The tile's disabled state prevents the realistic case; making it
  airtight needs a per-user lock, which is a decision for the day a user is
  proven to lose by it.
- The dial asks the server on open rather than remembering what it did,
  because the SOS may have been raised on another device and the dial is the
  only control that offers either action.

## Out of scope
- Telling contacts the user is safe. See the decision above.
- An SOS the user cancels as a mistake, as distinct from one they resolve.
  Both are `RESOLVED` for now; `CANCELLED` exists in `AlertLifecycleStatus`
  and no behavior writes it.
- Listing a user's own past SOS alerts. [alert-feed](alert-feed.md) reads logs
  addressed to the user, and an SOS's logs are addressed to contacts, so this
  needs its own spec.
- Resolving an alert the user did not raise, such as a city-wide alert. Those
  have no per-user lifecycle.
- Expiring an unresolved SOS automatically. No spec yet, and it would need a
  worker sweep of its own.
