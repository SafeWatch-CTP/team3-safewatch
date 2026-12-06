---
type: feature
---
# A user can set their location from the device, an address, the map, or coordinates

## Why
The map, the SOS alert, and the nearby-incident search all need to know where
the user is. The device's location is the fastest source, but permission can
be denied, the request can time out, or the device may have no GPS. A user in
any of those situations can still set their location by typing a street
address or tapping the map, or, as a last resort, by entering coordinates.

## Where it lives
- `apps/web/app/api/v1/location/route.ts` (`PUT`)
- `apps/web/app/api/v1/geocode/route.ts` (`GET`, address lookup)
- `apps/web/app/_components/location-picker.tsx` (client component)
- `apps/web/app/_components/location-map-picker.tsx` (the tap-to-pick map;
  browser-only, loaded with `ssr: false`)
- `apps/web/app/_components/location-request.ts` (`putLocation`, the save
  request with its timeout)
- `apps/web/app/_components/geocode-request.ts` (`findAddress`, the lookup
  request with its timeout)
- `apps/web/app/_components/device-location.ts` (`getDeviceLocation`, the
  browser Geolocation wrapper reused by the SOS button and the map)
- `packages/domain/src/zod_schemas/location.ts` (`updateLocationSchema`,
  `geocodeQuerySchema`)
- `packages/domain/src/queries/location.ts` (`saveUserLocation`)
- `packages/services/src/geocode.ts` (`geocodeAddress`, the provider seam) and
  `packages/services/src/data/nyc-geocode-sample.json` (the local fixture)
- `packages/redis/src/geo.ts` (`updateUserLocation`)

## Behavior
- The browser asks for location only after the user clicks "Use my
  location". Nothing asks on page load.
- The device request uses a 10-second timeout. Permission denied, timeout,
  position unavailable, and an unsupported browser all open the
  "Choose a location" panel, with one line saying why.
- While the device lookup is running, "Choose on map or by address instead"
  opens the panel. The timeout only starts once the user answers the
  browser's permission prompt, so without this a user who ignores the prompt
  would wait forever. A lookup that finishes after the user switched is
  ignored.
- The "Choose a location" panel offers three ways to pick a point:
  - **Address.** A "Street address" field and a "Find" button in a native
    `<form>` (Enter submits). Finding never saves on its own: the matched
    address and a pin on the panel's map are shown first, with a
    "Save this location" button.
  - **Map.** Clicking or tapping the panel's map drops a pin there; clicking
    again moves it. The chosen coordinates are shown as text, with the same
    "Save this location" button. The map starts at the saved location if
    there is one, otherwise at New York City.
  - **Coordinates.** "Enter coordinates" reveals the latitude and longitude
    fields. Each has a visible label; Enter submits.
- The address and coordinate forms are fully usable by keyboard. The map
  pin is pointer-only; keyboard users pick a point by address or
  coordinates.
- `GET /api/v1/geocode?q=<address>` resolves an address for the current
  user. Signed-out calls return `401`. `q` is validated with
  `geocodeQuerySchema`: trimmed, 3 to 200 characters, else `400`
  `VALIDATION_ERROR`.
- A match returns `200` with `{ source, label, latitude, longitude }`, where
  `label` is the provider's full matched address and `source` is `"sample"`
  or `"nominatim"`. No match returns `404` `NOT_FOUND` with the message
  "No match for that address."; with the local fixture, the message goes on
  to say that only a few demo NYC places are known and names one, so a real
  address missing from the fixture doesn't look like a broken lookup. A
  provider failure or timeout returns `500`
  `INTERNAL_ERROR` with a generic message. Raw provider errors never reach
  the client.
- A lookup that doesn't answer within 10 seconds is abandoned with "Address
  lookup took too long. Try again, or tap the map instead."
- When the address lookup is the local fixture (`source: "sample"`), the
  panel says that only a few demo NYC addresses are recognized.
- A failed or empty lookup shows its message and changes nothing: the
  previously saved location, if any, stays saved, and the typed address
  stays in the field.
- `PUT /api/v1/location` saves the current user's location. The server
  derives the user via the identity seam (see [auth](../auth.md)); the body
  never contains a user id. Every way of picking a point saves through this
  route with the same payload.
- The payload is validated with `updateLocationSchema`: `latitude` is a number
  from −90 to 90 and `longitude` is a number from −180 to 180, both inclusive
  and both required. Strings are not coerced; the forms convert their inputs
  to numbers before sending.
- The coordinate form validates with the same schema before sending. The
  server validates again and is the authority.
- A valid request replaces the user's previous location (one location per
  user) and returns `200` with `{ latitude, longitude }`.
- Validation failures and malformed JSON return `400` `VALIDATION_ERROR`
  with `{ error: { code, message } }`, and nothing is written.
- The location is stored under the authenticated session user's id. The
  client cannot choose the user id; signed-out calls return `401`.
- The store is Upstash Redis (see
  [ADR-0012](../../adr/0012-upstash-redis-cloud-dependency.md)). If Upstash is
  unreachable or unconfigured, the route returns `500` `INTERNAL_ERROR`. Raw
  store errors never reach the client.
- After a save, the component shows which method set the location:
  "Using your device location", "Using the address you entered" (with the
  matched address), "Using the point you picked on the map", or "Using the
  coordinates you entered". The user can switch to another method at any
  time.
- A successful save notifies the emergency-services map of the new
  coordinates so it can use them as the directions origin; see
  [nearby-emergency-services](./nearby-emergency-services.md).
- The component shows the server's `error.message` when a save fails. A
  network failure (no response at all) shows "Couldn't reach the server" and
  lets the user retry. No state leaves the user stuck without a way forward.
- A save that gets no answer within 10 seconds is abandoned and shows "The
  server took too long to answer". Saving never lasts forever.
- A point being saved stays on screen while it saves and after a save fails:
  typed coordinates stay in their form, and an address or map pick keeps its
  pin and "Save this location" button, so the user retries without starting
  over. A failed device save offers a "Retry" button instead.
- One click, one save: a second click or Enter press while a save is in
  flight sends nothing, even if it lands before the button re-renders as
  disabled. The same holds for "Find".

## UI states

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> locating: click "Use my location"
  idle --> choosing: click "Choose on map or by address"
  locating --> saving: position received
  locating --> choosing: denied / timeout / unavailable / unsupported
  locating --> choosing: click "Choose on map or by address instead"
  choosing --> finding: submit address
  finding --> choosing: match (pin shown) / no match / failure (message shown)
  choosing --> choosing: tap map (pin moves) / invalid coordinates (message shown)
  choosing --> saving: "Save this location" / submit valid coordinates
  saving --> saved: 200
  saving --> error: 400 / 401 / 500 (server message)
  saving --> error: network failure
  saving --> error: no answer within 10 s
  saving --> saving: second click / Enter (ignored)
  error --> saving: retry (device) / save again (address, map, coordinates)
  error --> choosing: click "Choose on map or by address" after a device failure
  saved --> locating: switch to device
  saved --> choosing: switch to another method
```

The component holds a single `status` value rather than separate booleans, so
"saving" and "error" cannot be true at once. The pending point (its
coordinates, which method produced it, and the matched address if any) is
held next to `status`. Which buttons show, and whether they are disabled, is
derived from those two, not stored.

| Status | What the user sees |
|---|---|
| idle | "Use my location" and "Choose on map or by address" |
| locating | "Finding your location…" and "Choose on map or by address instead" |
| choosing | The address form, the map, "Enter coordinates", and "Use my location"; once a point is picked, its pin, its address or coordinates, and "Save this location" |
| finding | The address form with a disabled "Finding…" button; the rest of the panel stays usable |
| saving | "Saving your location…"; the panel keeps the pending point with a disabled "Saving…" button |
| saved | The method in use and the coordinates (and matched address), plus a button to switch method |
| error | The message; the panel keeps the pending point, a device save shows "Retry" |

## Examples

| State / input | Behavior |
|---|---|
| User allows location | `PUT` sends device coordinates; 200; "Using your device location" |
| User denies location | "Choose a location" panel appears with a reason line |
| Address "350 5th Ave, New York" (Nominatim) | `GET /api/v1/geocode` 200; pin on the Empire State Building with the matched address; nothing saved until "Save this location" |
| Address "Empire State Building" (local fixture) | 200 `source: "sample"`; the demo-only note is shown |
| Address "zzzz nowhere" | 404 `NOT_FOUND`; "No match for that address." (plus the demo hint with the fixture); the previous location stays saved |
| Address "ab" | Client blocks it; sent directly, the route returns 400 `VALIDATION_ERROR` |
| Nominatim down | 500 `INTERNAL_ERROR`; generic message; map and coordinates still work |
| Tap the map, then tap elsewhere | The pin moves to the second point; only the second point is saved |
| Manual `{ latitude: 40.7128, longitude: -74.006 }` | 200; "Using the coordinates you entered" |
| Manual `{ latitude: 91, longitude: 0 }` | Client blocks it; sent directly, the route returns 400 `VALIDATION_ERROR`, nothing written |
| `{ latitude: 90, longitude: -180 }` | 200 (boundaries are inclusive) |
| `{ latitude: "40.7", longitude: 0 }` | 400 `VALIDATION_ERROR` (no coercion) |
| Body is not JSON | 400 `VALIDATION_ERROR` |
| Signed-out request to either route | 401; nothing is looked up or written |
| Upstash env vars unset | 500 `INTERNAL_ERROR`; generic message only |
| Dev server stopped, user clicks save | Error state with "Couldn't reach the server"; the pending point is still shown; saving again works once the server is back |
| Server accepts the request but never answers | After 10 s: "The server took too long to answer"; the pending point is kept |
| Double-click "Save this location" or "Find", or Enter twice | One request (one row in the Network tab) |
| Second save | Replaces the first; only one location per user is stored |

## Verify
- `pnpm vitest run tests/integration/user-location.test.ts` (uses an
  in-memory fake for `@project/redis`; no Upstash account needed).
- `pnpm vitest run tests/integration/geocode.test.ts`: signed-out 401, short
  query 400, fixture hit and miss, and, with `fetch` mocked, a Nominatim
  match, an empty result (404), a provider failure (500), a cached repeat
  (hit or miss) that makes no second provider request, and two lookups in a
  row spaced at least a second apart.
- `pnpm vitest run tests/unit/location-request.test.ts`: the save request's
  timeout, network failure, server message and non-JSON error body.
- `pnpm vitest run tests/unit/geocode-request.test.ts`: the lookup request's
  timeout, not-found and failure messages.
- With `pnpm dev` running, a signed-in browser session, and
  `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` set:
  - Deny location permission, then set the location by a fixture address,
    then by a map tap, then by coordinates. Each save returns `200` and the
    source line names the method.
  - With `GEOCODER_NOMINATIM_URL=https://nominatim.openstreetmap.org/search`
    set, find a real address; the pin lands on it.
  - Submitting `{"latitude":91,"longitude":0}` and malformed JSON returns
    `400` `VALIDATION_ERROR`; a signed-out call to either route returns `401`.
- In the browser: trigger every arrow in **UI states**; stop the dev server
  and save to confirm the error state keeps the pending point and saving
  again works once it is back.
- Double-click "Save this location" and "Find": the Network tab shows one
  request each time.
- Keyboard only: find an address and save it, then enter coordinates and
  save them, without a mouse.

## Constraints & decisions
- The routes use the Auth.js database session as the source of identity;
  client-supplied user ids are never accepted.
- Locations are stored in Upstash Redis, the one cloud dependency without a
  local stand-in; see [ADR-0012](../../adr/0012-upstash-redis-cloud-dependency.md).
- Address lookup is a seam: a bundled NYC fixture by default, Nominatim when
  `GEOCODER_NOMINATIM_URL` is set. The server makes the provider request,
  caches it, and spaces requests to meet Nominatim's usage policy; see
  [ADR-0016](../../adr/0016-address-lookup-provider.md).
- Lookups run only when the user submits the address. Nominatim's policy
  forbids search-as-you-type, so there is no autocomplete.
- The panel's map is separate from the incident map, so a tap meant to open
  an incident pin can't move the user's location.
- The location prompt is tied to a user click because browsers penalize
  prompts on page load, and a user who denies it once may not be asked again.
- One current location per user, overwritten on each save. The store keeps no
  history, so nothing here supports a location trail.
- The method ("device", "address", "map" or "coordinates") and the matched
  address are tracked in the component only and are not stored on the
  server; nothing server-side needs them yet.
- The coordinate ranges match `triggerSosAlertSchema`. The two schemas stay
  separate for now; merging them changes the SOS feature and needs that
  spec's update.
- Geolocation requires a secure context, so it works on `localhost` and
  HTTPS but not on a plain-HTTP LAN address. The panel covers that case.
- Redis geo storage rounds coordinates to roughly 0.6 m precision, so a read
  back may differ slightly from what was sent.

## Out of scope
- Continuous background tracking and "walk home" mode — no spec yet.
- Address autocomplete, saved places, and turning a map tap back into an
  address — no spec yet.
- Picking a location for a new incident report — there is no report form
  yet; it should reuse this panel when one is specified.
- Showing incidents on the map — see [incident-map](../incidents/incident-map.md).
- Using the location in an SOS alert — see [trigger-sos](../alerts/trigger-sos.md).
- Removing the location when the user goes offline — no spec yet.
