---
type: feature
---
# A user can trigger an SOS alert to their emergency contacts

## Why
When a user is in danger they need one action that tells every trusted
person on their emergency-contact list where they are, without typing a
message or choosing recipients under stress.

## Where it lives
- `apps/web/app/api/v1/alerts/route.ts`
- `packages/domain/src/queries/alerts.ts` (`triggerSosAlert`)
- `packages/domain/src/zod_schemas/alerts.ts` (`triggerSosAlertSchema`, `NoEmergencyContactsError`)
- `packages/db/prisma/schema/alerts.prisma` (`Alert`, `AlertLog`)
- `packages/db/prisma/schema/emergencyContact.prisma`

## Behavior
- `POST /api/v1/alerts` triggers one SOS alert for the current user.
- The server derives the acting user via the identity seam (see
  [auth](../auth.md)); the client never supplies a user id or a recipient list.
- The payload is validated with a shared Zod schema: `latitude` (−90 to 90)
  and `longitude` (−180 to 180) are required numbers; `message` is optional,
  trimmed, at most 500 characters, and an empty string is treated as absent.
- Recipients are every emergency contact owned by the current user. Other users' contacts are not read.
- One `Alert` is created with `severity: EMERGENCY`, `audience:
  EMERGENCY_CONTACTS`, `status: ACTIVE`, no linked incident, and the current
  user as its sender (`senderId`). Its body states the coordinates, a map
  link, and the user's message when present.
- One `AlertLog` is created per recipient contact with `channel: EMAIL` and
  `status: PENDING`.
- The `Alert` and all of its `AlertLog` rows are written in one transaction:
  either every row exists or none does.
- Success returns `201` with the alert and its delivery logs.
- A user with no emergency contacts gets `409` with code
  `NO_EMERGENCY_CONTACTS`, and nothing is written.
- A user whose previous SOS is still unresolved gets `409` with code
  `SOS_ALREADY_ACTIVE`, and nothing is written: one SOS per user at a time,
  whatever the caller. See [sos-resolve](sos-resolve.md).
- Validation failures and malformed JSON return `400` with
  `{ error: { code, message } }`, and nothing is written.
- Unknown or invalid auth state returns `401`.
- Raw Prisma errors and stack traces never reach the client.

## Examples

| State / input | Behavior |
|---|---|
| User has 2 contacts; `{ latitude: 40.7128, longitude: -74.006 }` | 201; one EMERGENCY alert with the user as `senderId`, 2 EMAIL logs in PENDING, body contains `40.7128, -74.006` |
| Another user also has contacts | Only the current user's contacts receive logs |
| `{ latitude: 91, longitude: 0 }` | 400 `VALIDATION_ERROR`; no alert written |
| Body is not JSON | 400 `VALIDATION_ERROR`; no alert written |
| User has 0 contacts | 409 `NO_EMERGENCY_CONTACTS`; no alert written |
| Same user triggers twice, first still unresolved | Second request 409 `SOS_ALREADY_ACTIVE`; one alert exists |
| `message: ""` | Treated as absent; body has coordinates only |

## Verify
- Run `pnpm vitest run tests/integration/sos-trigger.test.ts`.
- Manual check with `pnpm dev` running and an authenticated user who has at
  least one contact: submit an SOS using the browser session and confirm a
  `201` response with one log per contact. A signed-out request returns 401.

## Constraints & decisions
- The route records delivery intent only (`PENDING` logs); it does not send
  the email itself, so a slow or failing provider can never block or fail the
  SOS request. The worker sends: see [sos-email](sos-email.md).
- The `Alert` table has no coordinate columns, so the coordinates live in
  the alert body. It records the sender (`senderId`, deleted with the user)
  because the delivery logs that otherwise imply it are deleted with the
  contacts they went to, which would leave the alert, coordinates and all,
  tied to no one ([github-oauth](../auth/github-oauth.md)). An SOS written
  before the column existed has it backfilled from its logs, unless its
  contacts were already gone.
- An SOS with zero contacts is rejected rather than stored, because no one
  would be notified.
- Contacts are notified by `EMAIL` because they are not app users and hold no
  push subscription, and an address is what the contact list collects
  ([emergency-contact-form](../contacts/emergency-contact-form.md)). Email is
  the weaker emergency channel and that tradeoff is owned by
  [ADR-0020](../../adr/0020-sos-email-provider.md). An address is optional on a
  contact, so a log this route writes may name a contact that cannot be
  reached; [sos-email](sos-email.md) settles it `FAILED` with a reason.
- Repeated triggers are de-duplicated by the alert's own lifecycle rather
  than by a time window: the rule and its reasoning belong to
  [sos-resolve](sos-resolve.md).

## Out of scope
- Actually sending the email and moving logs past `PENDING` — worker
  behavior, see [sos-email](sos-email.md).
- Setting the user's `Profile.status` to `EMERGENCY` and live location
  streaming — no spec yet.
- Alert history listing — no spec yet.
- Resolving an SOS, and the one-at-a-time rule it makes possible — see
  [sos-resolve](sos-resolve.md).
- The control a user actually presses — see [sos-button](sos-button.md).
- Managing the contact list — see [contact-management](../contact-management.md).
