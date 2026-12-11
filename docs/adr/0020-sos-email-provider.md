# ADR-0020: SOS reaches emergency contacts over SMTP, off by default

## Status

Proposed

## Context

A triggered SOS writes one `AlertLog` per emergency contact and sends nothing ([trigger-sos](../specs/alerts/trigger-sos.md)). Something has to deliver it ([sos-email](../specs/alerts/sos-email.md)).

Emergency contacts are not app users. They have no account, no session and no push subscription, so Web Push ([ADR-0017](0017-web-push-notifications.md)) cannot reach them. The contact form collects a phone number, which is required, and an email address, which is optional ([emergency-contact-form](../specs/contacts/emergency-contact-form.md)). So the channel is SMS or email.

The options were:

- **SMS through a provider** (Twilio, MessageBird, AWS SNS). The right channel for an emergency: it arrives in seconds, needs no app, and is read. But every provider needs a funded account before the first message, trial accounts only send to numbers verified in their console, and US A2P 10DLC registration asks for business details this project does not have. A checkout could not send at all, and a reviewer could not run the drill.
- **A transactional email API** (Resend, SendGrid, Postmark, SES). One HTTP call and good deliverability, but each needs an account, an API key and a verified sending domain, and each puts a vendor SDK in
`packages/services`.
- **SMTP through `nodemailer`.** No account of our own: any mail account our team already has works, including a personal one with an app password. Every transactional provider above also speaks SMTP, so the same code reaches a real provider later by changing one URL. `nodemailer` is MIT, has no runtime dependencies, and is the reference Node SMTP client.

The seam contract ([seams.md](../specs/seams.md)) requires a working local default and production selected by configuration, not by a code branch.

## Decision

Send SOS alerts from the worker over SMTP with `nodemailer`, added as adependency of `packages/services` (with `@types/nodemailer` for development). Neither the web app nor the worker imports it directly; they
use `@project/services`.

- **Configuration.** Two environment variables, read at call time:
  - `SMTP_URL`: the whole connection, for example `smtps://user:app-password@smtp.example.com:465`. One variable rather than four, because every provider documents its SMTP settings as a URL and a partially filled set of host/port/user/password fields is a failure mode we would have to report on.
  - `EMAIL_FROM`: the sender, for example `SafeWatch <alerts@example.com>`. Every message is from this address. The triggering user's own address is never used as the sender and never appears in the message.
- **States.**
  - Both unset: email is **off**. This is the local default.
  - Both set, with a parseable `smtp:` or `smtps:` URL and a parseable
    address: email is **on**.
  - Any other combination: an **error**.
- **Off is the stand-in.** The dispatch round reads nothing, sends nothing and writes nothing; the logs stay `PENDING`, which is the honest "queued, nobody told" state. Turning email on is configuration alone.
- **Where the values live.** `SMTP_URL` carries a password, so it is a secret: the repo-root `.env` locally, a Container Apps secret when deployed. The worker sends, so it must be in the root `.env` and not
  `apps/web/.env.local`. `EMAIL_FROM` is not a secret.
- **Health.** `/api/health` reports `email: { source: "off" | "smtp", status }`. A partial or unparseable
configuration is `error` and answers `503`, like the push, facility and address-lookup seams. Validation parses the URL and the address in process: it never opens a socket to the SMTP host, so a mail outage does
not gate app traffic and `nodemailer`'s own `verify()` is not used here.
- **Sending.** One transport per send, with a 10-second connection, greeting and socket timeout, closed when the send settles. No connection pool: a round sends at most four messages concurrently and the worker exits between scheduled executions, so a pool would be held open for nothing.
- **The message.** Plain text only: no HTML part, no tracking pixel, no `Reply-To`. The subject names the user when `User.name` is set. The body opens by saying who triggered the SOS and why this contact is being written to, quotes the alert's own body (coordinates, a map link, the user's message), tells the contact to call them or 911, and closes by saying replies are not monitored, since a reply would reach the unwatched `EMAIL_FROM` mailbox. It carries no contact id, no user id and no alert id.
- **Tests never send.** The dispatch round takes its sender as an injected dependency and tests stub it, the same way the nearby-push round stubs `sendWebPush`.

## Consequences

- **Easier**: no account, no API key, no domain verification and no vendor SDK. A checkout sends real mail with any existing mail account, so the spec's manual drill is something a reviewer can actually run.
- **Easier**: swapping to a transactional provider, or to a provider's regional endpoint, is a new `SMTP_URL` and no code change.
- **Harder, and the real cost**: email is the weaker emergency channel. It can take minutes, it can land in a spam folder, and a contact who does not have their mail app open may not see it at all. SMS is what an emergency deserves. This ADR chooses a channel that works over a channel that is better, and a later ADR that adds SMS supersedes this one rather than replacing the code wholesale: the claiming, settling and staleness behavior in [sos-email](../specs/alerts/sos-email.md) is channel-agnostic.
- **Harder**: deliverability now depends on the sending account's reputation, not just its authentication. Relaying through a provider's own SMTP server means SPF and DKIM pass, and messages were still filed as junk in testing, by a consumer mailbox that had never heard from the sending address. A display name that does not match the sending address makes it worse, by looking like the spoofing it resembles. A domain we own, with SPF, DKIM and DMARC, is what fixes this, and it is a different `SMTP_URL` rather than a code change. Free accounts also cap messages per day, which a burst of SOS presses can hit.
- **Harder**: no delivery confirmation. SMTP accepting a message means the next hop took it, not that a person saw it. `SENT` means accepted, and `DeliveryStatus.DELIVERED` stays unwritten until bounce handling has a spec of its own.
- **Harder**: a contact with no email address cannot be reached at all, because the contact form keeps email optional. Those logs settle `FAILED` with a reason rather than waiting forever.
- **Accepted privacy tradeoff**: the SMTP host and every relay after it see the recipient's address, the sender's name when set, and the user's coordinates in the message body. That is strictly more than the push
service learns, since push payloads are encrypted end to end. Nothing
identifying beyond that is included.
- **Harder**: delivery runs in the worker, and [deploy](../specs/deploy.md) ships the web app only. Production keeps the variables unset until the worker is deployed, exactly as push does.

## See also

- [seams.md](../specs/seams.md): the local-default seam contract.
- [sos-email](../specs/alerts/sos-email.md): the feature that uses it.
- [trigger-sos](../specs/alerts/trigger-sos.md): what records the intent.
- [ADR-0017](0017-web-push-notifications.md): the sibling notification seam,
  and why it cannot serve emergency contacts.
- [ADR-0018](0018-worker-on-a-schedule.md): what bounds delivery latency in
  production.
