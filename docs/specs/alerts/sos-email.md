---
type: feature
---
# A triggered SOS alert is delivered to the user's emergency contacts by email

## Why
An SOS that only records intent notifies no one. A user who presses the button needs the people on their contact list to get a message with their location within seconds, and needs the record afterward to say honestly whether each contact was reached. Email is the channel the contact list already collects and the one a project checkout can send on with no paid provider account.

## Where it lives
- `packages/services/src/email.ts`: the email seam (`emailEnabled`,
  `emailHealth`, `sendEmail`). See [ADR-0020](../../adr/0020-sos-email-provider.md).
- `packages/services/src/index.ts`: re-exports the seam.
- `packages/services/src/queue.ts`: `SOS_TRIGGERED_JOB`, `enqueueSosTriggered`.
- `apps/worker/src/sos-email.ts`: claiming, sending, settling
  (`dispatchSosAlert`, `runSosEmailRound`).
- `apps/worker/src/index.ts`: handles `sos.triggered` from the queue in dev.
- `apps/worker/src/once.ts`: runs one dispatch round per scheduled execution.
- `apps/web/app/api/v1/alerts/route.ts`: queues one job after the transaction
  commits.
- `packages/domain/src/queries/alerts.ts`: writes `EMAIL` logs. The route
  still only records intent, per [trigger-sos](trigger-sos.md).
- `packages/db/prisma/schema/alerts.prisma`: `DeliveryChannel.EMAIL`,
  `DeliveryStatus.SENDING`.
- `apps/web/app/api/health/route.ts`: reports `email` alongside `push`.
- `.env.example`: the SMTP variables, commented out.

## Behavior
- **Trigger.** `POST /api/v1/alerts` ([trigger-sos](trigger-sos.md)) writes the `Alert` and one `PENDING` `EMAIL` log per contact in one transaction, then queues one `{ type: "sos.triggered", alertId }` message. Only the id travels: the worker re-reads everything else, so a stale or forged message cannot change what is sent or who it goes to.
- **Triggering never waits on the provider.** The queue call happens after the commit and is bounded at **2 seconds**: a queue that is slow or unreachable costs the SOS response that much and no more. A failure to queue, the timeout included, is logged, the request still answers `201`, and the next dispatch round picks the logs up.
- **Two paths, one sender.** The queue job dispatches one alert immediately (dev, where `index.ts` polls). A sweep of every unsent log is the backstop for a message that was never queued or was dropped: once per scheduled execution in production (per [ADR-0018](../../adr/0018-worker-on-a-schedule.md)), and every **60 seconds** in `pnpm dev`. Both call the same function.
- **The sweep.** One round selects `AlertLog` rows with `channel: EMAIL` and `status: PENDING` whose parent `Alert` has `audience: EMERGENCY_CONTACTS`, oldest first, at most **100** per round. The alert's own status is checked per log rather than in the query, so a cancelled or resolved alert's logs are read and settled instead of sitting `PENDING` forever.
- **Claiming.** A log is claimed by moving it `PENDING` to `SENDING` with a conditional update that still filters on `PENDING`. A claim that updates no row means another round took it, and this round skips it. Only a claimed log is ever sent.
- **Recipient.** The address comes from the log's own `emergencyContact.email`. A contact whose email is null is a log moved to `FAILED` with reason `no email address`, and nothing is sent: the contact form keeps email optional ([emergency-contact-form](../contacts/emergency-contact-form.md)), so a user can hold a contact this channel cannot reach.
- **Message.** The subject is `SOS from <name>` using the triggering user's `User.name`, or `SOS alert from a SafeWatch user` when that is null. In practice the name is always set, because profile completion writes it before a user reaches the app ([github-oauth](../auth/github-oauth.md)). The plain-text body has four parts, blank-line separated: a lead naming the user and why this contact is being written to; the alert's `body` verbatim, carrying the coordinates, the map link and the user's message when they typed one; a line telling the contact to call them, or 911 if they cannot be reached; and a line saying replies are not monitored. The alert's `title` is left out, being the constant `SOS alert` the subject already carries. There is no HTML part, no
tracking pixel, and no `Reply-To`. It carries no contact id, no user id, no alert id and no email address of the sender.
- **Sender.** Every message is sent from the single configured `EMAIL_FROM` address, never from the user's own address.
- **Settling.** A provider that accepts the message moves the log to `SENT`. A provider that rejects it, times out or throws moves it to `FAILED` with `failureReason` (at most 500 characters). Either way the log leaves `SENDING`.
- **Isolation.** One contact's failure never stops the others, and a failed dispatch round never fails the ingest or summary rounds that share the execution.
- **No retries.** A `FAILED` log is terminal. A later round never picks it up again, so one contact is emailed at most once per SOS.
- **Staleness.** A log whose parent alert was created more than **15 minutes** ago is moved to `FAILED` with reason `stale` and nothing is sent. A provider outage must not mail someone's family about an emergency that ended hours ago.
- **Resolved or cancelled alerts.** A log whose parent alert is no longer `ACTIVE` is moved to `FAILED` with reason `alert <status>`, unsent.
- **Concurrency.** At most **4** sends are in flight per round, each with a **10-second** timeout, so a slow provider costs a round seconds rather than one timeout per contact.
- **Email not configured.** With `SMTP_URL` unset, `emailEnabled()` is false: the round reads nothing, sends nothing, writes nothing, and the logs stay `PENDING`. That is the honest "contacts queued" state, and it is what a checkout shows until the ADR's variables are set.
- **Health.** `GET /api/health` reports `email: { source: "off", status: "ok" }` with no configuration, `{ source: "smtp", status: "configured" }` with it, and `{ source: "smtp", status: "error" }` when the configuration is partial or unparseable. It never connects to the SMTP host, so a provider outage does not gate app traffic. Same shape as `push`.

## Examples

| State / input | Behavior |
|---|---|
| SOS with 3 contacts that all have emails, email configured, provider accepts all | 3 messages; 3 logs `SENT`; alert unchanged |
| A contact whose email is null | That log `FAILED` with reason `no email address`; nothing sent to it; the others `SENT` |
| Every contact's email is null | `201` from the route; every log `FAILED`; no message sent |
| Provider rejects one address | That log `FAILED` with the provider's reason; the other 2 `SENT` |
| Provider times out after 10 s | That log `FAILED`, reason names the timeout; the round finishes |
| Email not configured | Nothing sent; logs stay `PENDING`; health reports `email.source: "off"` |
| Queueing the job throws | `201` from the route; the logs still go out in the next scheduled round |
| The same `sos.triggered` job delivered twice | The second run claims nothing and sends nothing |
| Two rounds overlap on one log | Exactly one claims it; exactly one message |
| Triggering user's `name` is null | Subject is `SOS alert`; the body is unchanged |
| Alert created 20 minutes ago, still `PENDING` | Log `FAILED` with reason `stale`; nothing sent |
| Alert `CANCELLED` before the round runs | Log `FAILED` with reason `alert CANCELLED`; nothing sent |
| A log already `SENT` | Never read by a later round |
| 120 pending logs | 100 this round, the rest next round, oldest first |

## Verify
- `pnpm test` covers the examples above:
  - `tests/integration/sos-email.test.ts`: a real triggered SOS, with `sendEmail` stubbed through the round's dependency object. Asserts one send per contact with an email, the recipient addresses, the subject with and without a user name, the settled statuses, the null-email, stale and cancelled paths, the 100-row cap, that a second run of the same job sends nothing, that two overlapping rounds send exactly one message, and that an unconfigured seam sends nothing and leaves the logs `PENDING`. `sosEmailFor` is covered here too: the lead, the call line and the not-monitored line, with and without a user name.
  - `tests/unit/email.test.ts`: `emailEnabled` and `emailHealth` over a set, unset, empty and malformed `SMTP_URL`, and over each variable set without the other.
  - `tests/integration/sos-trigger.test.ts`: updated to assert `EMAIL` logs.
- **Dead-feature check.** Delete `dispatchSosAlert` and `tests/integration/sos-email.test.ts` must fail: the stub is asserted on, not merely installed.
- **Manual drill** (needs `SMTP_URL` and `EMAIL_FROM` in the repo-root `.env` and `pnpm dev`):
  1. Sign in, add yourself as an emergency contact with your own email address, trigger an SOS.
  2. The message arrives within seconds, with coordinates and a map link that opens the right place.
  3. `pnpm --filter @project/db exec prisma studio` shows that log `SENT`.
  4. Add a second contact with the email left blank and trigger again: that log is `FAILED` with reason `no email address` and the first contact still receives a message.
  5. Unset the variables, restart, trigger again: no message, the log stays `PENDING`, and `curl -s localhost:3000/api/health` shows `email.source: "off"`.

## Constraints & decisions
- **The worker sends; the web app only records.** Holding an SOS response behind a provider call is the one thing [trigger-sos](trigger-sos.md) rules out, and splitting "who sends" across two processes would double the duplicate-send problem.
- **Email, not SMS.** The contact form already collects an address, SMTP needs no per-message cost or number verification, and a checkout can send with any mail account. The cost is delivery latency and spam filtering, which an emergency channel should not depend on alone. See
[ADR-0020](../../adr/0020-sos-email-provider.md).
- **Only the alert id is queued**, so the worker's view of recipients always comes from the database.
- **`SENDING` exists so a duplicate cannot happen.** The queue delivers at least once and a sweep can overlap a job, so "read `PENDING`, then send" would mail a contact twice. The conditional claim is the lock, and it costs one additive enum value.
- **A contact with no email is a `FAILED` log, not a skipped one.** The user chose that contact and deserves a record that says plainly nobody was reached, rather than a row that stays `PENDING` forever.
- **An SOS whose contacts all lack emails is still accepted.** Rejecting it would mean the route reads and judges addresses, which is [trigger-sos](trigger-sos.md)'s contract to change, and a `201` with failed
  logs is the honest record of what happened.
- **A failed send is never retried.** Retrying needs an attempt counter and a backoff, which is a schema change and a different spec. A terminal `FAILED` with a reason is more honest than a row that may or may not be tried again.
- **15 minutes is the staleness cap**, chosen so a queue backlog or an outage cannot deliver an emergency message long after the emergency.
- **The message carries no identifiers**, so a mail provider's logs hold a location and a name at most, never a database id. Setting no `Reply-To` does not stop a contact replying: a reply goes to the single `EMAIL_FROM` address, a mailbox nobody watches, which is why the body says replies are not monitored and tells them to call instead.
- **Addresses are never normalized or rewritten.** The contact form stores what the user typed and validates it there ([emergency-contact-form](../contacts/emergency-contact-form.md)).
- **Email is off by default**, per the seam pattern in [seams](../seams.md): a project checkout sends no mail and costs nothing.
- **Delivery latency in production is bounded by the worker's schedule**, not by this code. See [ADR-0018](../../adr/0018-worker-on-a-schedule.md).
- **No per-user rate limiting.** Repeated presses create repeated alerts ([trigger-sos](trigger-sos.md)) and each one mails every contact. That is a nuisance and a spam-reputation risk, and it is the first thing to revisit after this lands.

## Out of scope
- SMS to emergency contacts. No spec and no provider account; this spec replaces that plan.
- Push to emergency contacts: contacts are not app users and hold no push subscription. No spec.
- Delivery receipts and bounce handling (`DELIVERED`, provider webhooks). The
  enum has `DELIVERED` and nothing writes it. No spec.
- Retries, attempt counters and backoff. No spec.
- Address verification, so a typo still counts as `SENT`: [emergency-contact-form](../contacts/emergency-contact-form.md) names this out of scope too.
- Showing a contact's delivery status in the app: [alert-feed](alert-feed.md) owns the feed and reads only the user's own logs. No spec for the contact view yet.
- Cancelling or resolving an SOS: no spec, and this spec only reads the status that spec would write.
- Live location streaming after the first message. No spec.
- Push to nearby users: [nearby-incident-push](nearby-incident-push.md).
