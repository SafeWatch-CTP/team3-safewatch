# ADR-0017: Web Push with VAPID keys from the environment

## Status

Proposed. Where resident-report pushes are sent from:
[ADR-0022](0022-report-push-from-the-web-app.md).

## Context

A user should hear about a new incident near their saved location while the
app is closed ([nearby-incident-push](../specs/alerts/nearby-incident-push.md)).
SafeWatch is a web app with no native client. So the channel is the
browser's Push API:
- a service worker receives the push and shows the notification;
- the server sends to the push service the browser chose (FCM for Chrome,
  Mozilla autopush, Apple for Safari).

Sending requires two things:
- a VAPID key pair, which identifies our server to the push service;
- encrypting each payload for the receiving browser (RFC 8291 `aes128gcm`).

Both are fiddly cryptography, and getting either wrong fails silently. The
options were:
- **A hosted push provider** (OneSignal, Firebase Cloud Messaging as a
  provider): adds an account, a vendor SDK in the browser and a third party
  that sees every notification.
- **Implementing VAPID and RFC 8291 with `node:crypto`**: no dependency, but
  security-sensitive code we would own and test ourselves.
- **The `web-push` npm package**: the reference Node implementation of both.
  It has no account, no browser SDK, and is MIT licensed.

The seam contract ([seams.md](../specs/seams.md)) requires a working local
default and production selected by configuration.

## Decision

Send Web Push from the worker with `web-push`, added as a dependency of
`packages/services` (with `@types/web-push` for development). Neither the
web app nor the worker imports it directly; they use `@project/services`.

- **Configuration.** Three environment variables, read at call time:
  - `WEB_PUSH_PUBLIC_KEY` and `WEB_PUSH_PRIVATE_KEY`: the VAPID pair, made
    once with `pnpm --filter @project/services exec web-push
    generate-vapid-keys`.
  - `WEB_PUSH_SUBJECT`: a `mailto:` or `https:` contact for push services.
- **States.**
  - All three unset: push is **off**. This is the local default.
  - All three set and valid, with the public key the pair of the private
    one: push is **on**.
  - Any other combination: an **error**.
- **Where the keys live.**
  - The private key is a secret: `.env` locally, a Container Apps secret
    when deployed.
  - The public key is not a secret. The web app reads it on the server at
    request time and passes it to the page. It is not a `NEXT_PUBLIC_`
    build-time variable, so the one image CI builds works with any key
    pair.
- **Off is the stand-in.**
  - The web control says push isn't set up, and no browser can subscribe.
  - The worker skips matching and delivery.
  - Turning push on is configuration alone. It works on `localhost`, since
    browsers allow service workers there and push services accept those
    subscriptions.
- **Health.** `/api/health` reports
  `push: { source: "off" | "web-push", status }`. A partial or invalid
  configuration is `error` and answers `503`, like the facility and
  address-lookup seams. Validation signs a throwaway VAPID header locally
  and never contacts a push service.
- **Endpoints.** The worker sends to the URL a browser gave it. That URL
  must be `https` on the standard port, on a known browser push service:
  `fcm.googleapis.com`, `updates.push.services.mozilla.com`,
  `*.push.apple.com` or `*.notify.windows.com`. Anything else is refused
  when stored and again before sending, so a client can't make the worker
  call an internal or arbitrary host. A new browser vendor's push service
  needs adding to that list.
- **Subscriptions.** Subscriptions are rows in Postgres
  (`PushSubscription`: endpoint, `p256dh`, `auth`, owner). A push service
  answering `404` or `410` means the subscription expired, and the row is
  deleted.
- **Sending.** Pushes are sent with a 1-hour `TTL`, high urgency and a
  10-second socket timeout. Tests stub the sender and never reach a push
  service.

## Consequences

- **Easier**: no account and no vendor SDK. Notifications work in every
  current desktop and Android browser, and in Safari on iOS 16.4+ once the
  site is added to the home screen.
- **Easier**: payloads are end-to-end encrypted to the browser. The push
  service sees the endpoint, the payload size and timing, and our VAPID
  public key, never the content.
- **Harder**: a new runtime dependency, with transitive ones (`http_ece`,
  `asn1.js`, `jws`, `https-proxy-agent`), carries its own update and audit
  cost.
- **Harder**: changing the VAPID key pair invalidates every existing
  subscription. A browser notices on its next visit to `/alerts` and turns
  the control off, and the user turns it on again. Rotate only on
  compromise.
- **Harder**: delivery runs in the worker, and [deploy](../specs/deploy.md)
  ships the web app only. Production keeps the variables unset until the
  worker is deployed.
- **Accepted privacy tradeoff**: the browser's push service (Google,
  Mozilla or Apple) learns that this browser receives pushes from our
  origin, and when.

## See also

- [seams.md](../specs/seams.md): the local-default seam contract.
- [nearby-incident-push](../specs/alerts/nearby-incident-push.md): the
  feature that uses it.
