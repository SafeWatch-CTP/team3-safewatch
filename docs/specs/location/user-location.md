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
In an emergency, typing a full address is too slow, so the address field
suggests matches as the user types.

## Where it lives
- `apps/web/app/api/v1/location/route.ts` (`PUT`)
- `apps/web/app/api/v1/geocode/route.ts` (`GET`, address lookup)
- `apps/web/app/_components/location-picker.tsx` (client component)
- `apps/web/app/_components/location-map-picker.tsx` (the tap-to-pick map
  with its draggable pin; browser-only, loaded with `ssr: false`)
- `apps/web/app/_components/picked-point.ts` (the picked point, how a drag
  changes it, and the saved line for each method)
- `apps/web/app/_components/location-request.ts` (`putLocation`, the save
  request with its timeout)
- `apps/web/app/_components/address-combobox.tsx` (the address field with
  its suggestion list)
- `apps/web/app/_components/geocode-request.ts` (`findAddresses`, the lookup
  request with its timeout and cancellation)
- `apps/web/app/_components/recent-addresses.ts` (the recent-address list
  kept in the browser's `localStorage`)
- `apps/web/app/_components/coordinate-input.ts` (`readCoordinateInput`,
  reading coordinates and map links typed or pasted into the address field)
- `apps/web/app/_components/device-location.ts` (`getDeviceLocation`, the
  browser Geolocation wrapper reused by the SOS button and the map, and
  `getDevicePosition`, the same lookup with its reported accuracy)
- `packages/domain/src/zod_schemas/location.ts` (`updateLocationSchema`,
  `geocodeQuerySchema`)
- `packages/domain/src/queries/location.ts` (`saveUserLocation`)
- `packages/services/src/geocode.ts` (`searchAddresses`, the provider seam) and
  `packages/services/src/data/nyc-geocode-sample.json` (the local fixture)
- `packages/redis/src/geo.ts` (`updateUserLocation`)

## Behavior
- The browser asks for location only after the user clicks "Use my
  location". Nothing asks on page load.
- The device request uses a 10-second timeout. Permission denied, timeout,
  position unavailable, and an unsupported browser all open the
  "Choose a location" panel, with one line saying why.
- **Imprecise device locations.** The browser reports how accurate a device
  location is, as a radius in metres. A location accurate to 100 m or
  better saves straight away, as before. Anything less precise, or with no
  reported accuracy, is not saved silently:
  - The "Choose a location" panel opens with the device's point pinned and
    a shaded circle of that radius around it. The map zooms to fit the
    circle.
  - The panel shows "Device location: <coordinates>" and "Accurate to about
    850 m", with "Save this location", which receives focus.
  - The status line says "Your device's location is only accurate to about
    850 m, so it hasn't been saved. Check the pin: drag it to where you
    are, find an address, or save it as is." With no reported accuracy it
    says "Your device didn't report how accurate its location is, so it
    hasn't been saved." followed by the same instruction.
  - Saving it as is saves the device's point; the saved line reads "Using
    your device location, accurate to about 850 m".
  - Dragging the pin or tapping the map makes a map pick, and the circle
    goes away. Finding an address replaces it as any pick does.
  - Accuracy is shown rounded up: to the next 10 m below 1 km ("about 850
    m"), to the next 0.1 km from 1 km ("about 1.3 km").
- While the device lookup is running, "Choose on map or by address instead"
  opens the panel. The timeout only starts once the user answers the
  browser's permission prompt, so without this a user who ignores the prompt
  would wait forever. A lookup that finishes after the user switched is
  ignored.
- The "Choose a location" panel offers three ways to pick a point:
  - **Address.** A "Street address" field that suggests up to 5 matching
    places as the user types, plus a "Find" button in a native `<form>`.
    Picking a suggestion, or pressing Enter or "Find" with none
    highlighted (which takes the top match), puts a pin on the panel's map
    and shows the matched address with a "Save this location" button, which
    receives focus. Nothing saves until that button is pressed.
  - **Map.** Clicking or tapping the panel's map drops a pin there; clicking
    again moves it. The chosen coordinates are shown as text, with the same
    "Save this location" button. The map starts at the saved location if
    there is one, otherwise at New York City.
- **Dragging the pin.** Whatever placed the pin (an address, a recent
  address, coordinates in the address field, a map tap, or an imprecise
  device location), the user can
  drag it to fine-tune the point before saving, for example from a
  building's centre to its entrance. Nothing saves until "Save this
  location" is pressed.
  - Dragging an address pin keeps the matched address and adds "Pin moved
    to 40.74851, -73.98571" below it. The saved line reads "Using the
    address you entered, pin adjusted", and the adjusted point is what is
    saved and what the recent-address list remembers for that address.
  - Dragging any other pin turns it into a map pick: "Picked point" shows the
    new coordinates and the saved line reads "Using the point you picked on
    the map".
  - The map doesn't re-centre after a drag; the pin stays where it was
    dropped.
  - The pin can't be dragged while a save is in flight.
  - The pin has a 44 px touch target around its 24 px dot, so it can be
    grabbed on a phone, and shows a grab cursor on hover.
  - **Coordinates.** "Enter coordinates" reveals the latitude and longitude
    fields. Each has a visible label; Enter submits.
- Suggestions appear once the field holds at least 3 characters and the
  user has paused typing for 300 ms. A newer keystroke cancels the request
  for older text, so stale suggestions never replace newer ones. While a
  request is pending the list shows "Searching…"; with no matches it shows
  "No matches"; a failed request shows its message under the field and
  typing again retries.
- The address field is an ARIA combobox: Down and Up move through the
  suggestions, Enter picks the highlighted one, Escape closes the list, and
  a polite live region announces how many suggestions there are. Clicking
  or tapping a suggestion picks it.
- **Recent addresses.** When the address field has focus and is empty, the
  list shows up to 3 addresses this user recently saved, newest first, under
  a "Recent" heading. They work like suggestions: the same keys, the same
  click, and picking one pins it and focuses "Save this location". Picking a
  recent address makes no lookup request. The live region announces how many
  recent addresses there are. With none stored, nothing is shown.
- **Coordinates and map links in the address field.** If the field holds
  coordinates or a map link instead of an address, the browser reads the
  point from it and sends no lookup request. The list offers one option,
  "Use coordinates 40.7484, -73.9857". Picking it, or pressing Enter or
  "Find", pins the point and focuses "Save this location", the same as a
  suggestion. The saved method reads "Using the coordinates you entered".
  Recognized forms:
  - Two decimal numbers, latitude first, separated by a comma or a space:
    `40.7484, -73.9857`, `40.7484,-73.9857`, `40.7484 -73.9857`. Both
    numbers need a decimal point.
  - Google Maps links (`google.com/maps/…`): the place's own pin
    (`!3d<lat>!4d<lon>`) if present, then the `q`, `query`, `ll` or `center`
    parameter, then the `@<lat>,<lon>` view position.
  - Apple Maps links (`maps.apple.com`): the `coordinate`, `ll`, `q` or `sll`
    parameter.
  - OpenStreetMap links (`openstreetmap.org`): `mlat`/`mlon`, then
    `#map=<zoom>/<lat>/<lon>`.
  - `geo:<lat>,<lon>` links.

  Coordinates outside the saveable range show the same message as the
  coordinate form ("Latitude must be between -85.05 and 85.05."). A short
  link (`maps.app.goo.gl`, `goo.gl`) shows "Short links can't be read here.
  Open the link, then copy the coordinates or the full link from the
  address bar." Any other link without coordinates shows "This link has no
  coordinates in it. Paste coordinates like 40.7484, -73.9857, or type the
  address."
- An address enters the recent list only when a location chosen by address
  is saved successfully; picking without saving doesn't count. Saving an
  address that is already in the list moves it to the top, and the oldest
  drops off after 3. Map taps, coordinates and device locations are not
  recorded, and neither are coordinates or links entered in the address
  field.
- The list is kept in the browser's `localStorage`, separately for each
  user, and is never sent to the server. If storage is unavailable or holds
  anything invalid, the bad entries are ignored and the field behaves as if
  nothing was stored.
- The address and coordinate forms are fully usable by keyboard. The map
  pin, including dragging it, is pointer-only; keyboard users pick or
  correct a point by address or coordinates.
- `GET /api/v1/geocode?q=<text>&lat=<lat>&lon=<lon>` serves both the
  suggestions and "Find". Signed-out calls return `401`. The query is
  validated with `geocodeQuerySchema`: `q` trimmed, 3 to 200 characters;
  `lat` and `lon` optional, together, in range. Anything else returns `400`
  `VALIDATION_ERROR`.
- `lat`/`lon` bias results toward an area. The client sends the saved
  location if there is one, otherwise New York City. The server rounds them
  to one decimal (about 10 km) before they reach the provider.
- The route returns `200` with `{ source, results }`: `source` is `"sample"`
  or `"photon"`, and `results` holds up to 5 `{ label, latitude, longitude }`
  in the United States, best first. No match is `200` with an empty
  `results`, which the UI shows as "No matches" (with the local fixture,
  "No matches in the demo list — try “Empire State Building”"). A provider
  failure or timeout returns `500` `INTERNAL_ERROR` with a generic message.
  Raw provider errors never reach the client.
- Queens house numbers are hyphenated ("71-09 Park Ave"), and people often
  type them without the hyphen. With Photon, when the text starts with a 4-
  or 5-digit number followed by more words, the server also searches with a
  hyphen before the last two digits ("7109 park ave" also searches "71-09
  park ave"). Results are ordered:
  1. Results whose house number is the hyphenated form.
  2. Results whose house number is the number as typed.
  3. The rest of the results for the text as typed.
  4. The rest of the results for the hyphenated form.

  Duplicate labels appear once, and there are at most 5 results. If either
  search fails, the lookup fails.
- A house number that Photon returns as two digit groups ("71 09") is shown
  hyphenated: "71-09 Park Avenue, …".
- Photon gives every New York City address the city "New York". When the
  result's district is one of the five boroughs (Manhattan, Brooklyn,
  Queens, The Bronx, Staten Island), the label shows the borough in place of
  the city: "71-09 Park Avenue, Queens, New York 11365". Elsewhere the label
  uses the city, then the district, then the county.
- A lookup that doesn't answer within 10 seconds is abandoned with "Address
  lookup took too long. Try again, or tap the map instead."
- When the address lookup is the local fixture (`source: "sample"`), the
  panel says that only a few demo NYC places are recognized.
- A failed or empty lookup changes nothing: the pin, the previously saved
  location, and the typed text all stay.
- `PUT /api/v1/location` saves the current user's location. The server
  derives the user via the identity seam (see [auth](../auth.md)); the body
  never contains a user id. Every way of picking a point saves through this
  route with the same payload.
- The payload is validated with `updateLocationSchema`: `latitude` is a number
  from −85.05 to 85.05 and `longitude` is a number from −180 to 180, both inclusive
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
  "Using your device location" (with "accurate to about …" for a confirmed
  imprecise one), "Using the address you entered" (with the matched
  address), "Using the point you picked on the map", or "Using the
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
  over. A failed save of a precise device location offers a "Retry" button
  instead; an imprecise one keeps its pin, circle, and "Save this location"
  in the panel.
- One click, one save: a second click or Enter press while a save is in
  flight sends nothing, even if it lands before the button re-renders as
  disabled. "Find" pressed while suggestions for the same text are loading
  waits for them instead of sending a second request.

## UI states

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> locating: click "Use my location"
  idle --> choosing: click "Choose on map or by address"
  locating --> saving: position accurate to 100 m or better
  locating --> choosing: position less accurate (pin and circle shown)
  locating --> choosing: denied / timeout / unavailable / unsupported
  locating --> choosing: click "Choose on map or by address instead"
  choosing --> choosing: type (suggestions update)
  choosing --> choosing: pick suggestion or pasted coordinates (pin shown)
  choosing --> finding: Enter / "Find" with no suggestion highlighted
  finding --> choosing: top match (pin shown) / no match / failure (message shown)
  choosing --> choosing: tap map or drag pin (pin moves) / invalid coordinates (message shown)
  error --> choosing: drag pin after a failed save (pin moves)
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
coordinates, which method produced it, the matched address if any, and
whether an address pin was dragged) is
held next to `status`. Which buttons show, and whether they are disabled, is
derived from those two, not stored.

| Status | What the user sees |
|---|---|
| idle | "Use my location" and "Choose on map or by address" |
| locating | "Finding your location…" and "Choose on map or by address instead" |
| choosing | The address field (with its suggestion list while typing), the map, "Enter coordinates", and "Use my location"; once a point is picked, its pin, its address or coordinates, and "Save this location" |
| finding | The address form with a disabled "Finding…" button; the rest of the panel stays usable |
| saving | "Saving your location…"; the panel keeps the pending point with a disabled "Saving…" button |
| saved | The method in use and the coordinates (and matched address), plus a button to switch method |
| error | The message; the panel keeps the pending point, a device save shows "Retry" |

## Examples

| State / input | Behavior |
|---|---|
| User allows location | `PUT` sends device coordinates; 200; "Using your device location" |
| Device reports accuracy 35 m | Saved straight away, as above |
| Device reports accuracy 100 m | Saved straight away (100 m counts as precise) |
| Device reports accuracy 850 m | Nothing sent; panel opens with the pin, an 850 m circle, "Accurate to about 850 m", and "Save this location" focused |
| Then press "Save this location" | `PUT` sends the device point; "Using your device location, accurate to about 850 m" |
| Or drag the pin first | Circle disappears; "Picked point" with the dragged coordinates; saved as a map pick |
| Device reports accuracy 1234 m | "about 1.3 km" |
| Device reports no accuracy | Not saved; the "didn't report how accurate" message; no circle |
| Save of an imprecise device location fails | Panel keeps the pin, circle, and "Save this location"; no "Retry" button |
| User denies location | "Choose a location" panel appears with a reason line |
| Type "350 5th" (Photon) and pause | One request; up to 5 suggestions, the Empire State Building among them |
| Pick that suggestion | Pin on the Empire State Building with the matched address; "Save this location" focused; nothing saved yet |
| Type "350 5th Ave, New York" and press Enter with nothing highlighted | The top match is pinned |
| Type "emp" (local fixture) | Suggestion "Empire State Building, …"; `source: "sample"`; the demo-only note is shown |
| Type "zzzz nowhere" | 200 with `results: []`; "No matches"; the previous location stays saved |
| Type "ab" | No request; sent directly, the route returns 400 `VALIDATION_ERROR` |
| Type "7109 park ave" (Photon) | "71-09 Park Avenue, Queens, New York 11365" is the first suggestion; other 7109 addresses follow |
| Type "350 5th ave" (Photon) | A Manhattan and a Brooklyn "350 5th Avenue" read "…, Manhattan, New York" and "…, Brooklyn, New York" |
| Focus the empty address field after saving two addresses | "Recent" list with both, the last saved first; no request |
| Arrow to a recent address and press Enter | Pinned and "Save this location" focused; no lookup request |
| Save a fourth address | The oldest of the first three drops off the recent list |
| Pick a suggestion but don't save it | The recent list is unchanged |
| A different user signs in on the same browser | Their recent list is empty |
| `localStorage` holds malformed JSON for the list | No recent list; suggestions work as usual |
| Paste "40.7484, -73.9857" into the address field | One option "Use coordinates 40.7484, -73.9857"; no lookup request |
| Press Enter on it | Pinned; "Save this location" focused; saved as "Using the coordinates you entered" |
| Paste `https://www.google.com/maps/place/Empire+State+Building/@40.7484405,-73.9882393,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d40.7484405!4d-73.9856644` | Option uses 40.7484405, -73.9856644 (the place's pin, not the view position) |
| Paste `https://maps.apple.com/?ll=40.7484,-73.9857&q=Empire` | Option uses 40.7484, -73.9857 |
| Paste `https://www.openstreetmap.org/#map=17/40.74844/-73.98566` | Option uses 40.74844, -73.98566 |
| Paste "89.5, 10.1" | "Latitude must be between -85.05 and 85.05."; no option, no request |
| Paste `https://maps.app.goo.gl/abc123` | The short-link message; no request |
| Paste `https://example.com/page` | The no-coordinates message; no request |
| Type "71 09 park" | Treated as an address (no decimal points), suggestions as usual |
| Pick "Empire State Building, …", then drag the pin half a block | "Matched address: Empire State Building, …" plus "Pin moved to <new coordinates>"; the map doesn't re-centre |
| Save it | `PUT` sends the dragged point; "Using the address you entered, pin adjusted"; the recent list keeps the dragged point for that address |
| Tap the map, then drag the pin | "Picked point" updates to the dragged coordinates |
| Paste "40.7484, -73.9857", pick it, then drag the pin | Becomes a map pick: "Picked point" with the dragged coordinates |
| Drag the pin while "Saving…" | The pin doesn't move |
| Type "71-09 park ave" (Photon) | One provider request; the same address first |
| Type "12345 Main St" (Photon) | Two provider requests; a 12345 Main St comes before results that only match the street |
| Type "350 5th ave" quickly | One request, for the full text, not one per keystroke |
| Photon down | 500 `INTERNAL_ERROR`; generic message under the field; map and coordinates still work |
| Tap the map, then tap elsewhere | The pin moves to the second point; only the second point is saved |
| Manual `{ latitude: 40.7128, longitude: -74.006 }` | 200; "Using the coordinates you entered" |
| Manual `{ latitude: 91, longitude: 0 }` | Client blocks it; sent directly, the route returns 400 `VALIDATION_ERROR`, nothing written |
| `{ latitude: 85.05, longitude: -180 }` | 200 (boundaries are inclusive) |
| `{ latitude: 90, longitude: 0 }` | 400 `VALIDATION_ERROR` "Latitude must be between -85.05 and 85.05."; nothing written |
| `{ latitude: "40.7", longitude: 0 }` | 400 `VALIDATION_ERROR` (no coercion) |
| Body is not JSON | 400 `VALIDATION_ERROR` |
| Signed-out request to either route | 401; nothing is looked up or written |
| Upstash env vars unset | 500 `INTERNAL_ERROR`; generic message only |
| Dev server stopped, user clicks save | Error state with "Couldn't reach the server"; the pending point is still shown; saving again works once the server is back |
| Server accepts the request but never answers | After 10 s: "The server took too long to answer"; the pending point is kept |
| Double-click "Save this location", or Enter twice | One save request (one row in the Network tab) |
| Second save | Replaces the first; only one location per user is stored |

## Verify
- `pnpm vitest run tests/integration/user-location.test.ts` (uses an
  in-memory fake for `@project/redis`; no Upstash account needed).
- `pnpm vitest run tests/integration/geocode.test.ts`: signed-out 401, bad
  query 400 (short, long, half a bias point), fixture prefix suggestions and
  an empty result, and, with `fetch` mocked, Photon results mapped to labels
  and filtered to the US, the rounded bias sent, a provider failure (500), a
  cached repeat that makes no second provider request, two lookups in a
  row spaced at least 200 ms apart, the hyphenated Queens search and its
  ordering, no second search for text that is already hyphenated, a
  failed second search failing the lookup, and the borough in place of
  "New York" in labels.
- `pnpm vitest run tests/unit/coordinate-input.test.ts`: every recognized
  form in **Examples**, the place pin preferred over the view position,
  out-of-range coordinates, short links, links without coordinates, and
  address text (including whole-number pairs) left alone.
- `pnpm vitest run tests/unit/picked-point.test.ts`: dragging an address pin
  keeps its label and marks it adjusted, dragging any other pin makes a map
  pick, the saved line for each, which device locations count as imprecise
  (over 100 m or unreported), and the rounded accuracy wording.
- `pnpm vitest run tests/unit/device-location.test.ts`: `getDevicePosition`
  returns the coordinates and the reported accuracy, `getDeviceLocation`
  still returns coordinates only, and both report denied, timeout,
  unavailable, and unsupported.
- `pnpm vitest run tests/unit/recent-addresses.test.ts`: newest first,
  capped at 3, a repeat moves to the top, lists kept apart per user, invalid
  stored entries ignored, and storage that throws or is missing.
- `pnpm vitest run tests/unit/location-request.test.ts`: the save request's
  timeout, network failure, server message and non-JSON error body.
- `pnpm vitest run tests/unit/geocode-request.test.ts`: the lookup request's
  timeout, cancellation, and failure messages.
- With `pnpm dev` running, a signed-in browser session, and
  `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` set:
  - Deny location permission, then set the location by a fixture address,
    then by a map tap, then by coordinates. Each save returns `200` and the
    source line names the method.
  - With `GEOCODER_PHOTON_URL=https://photon.komoot.io/api` set, type part
    of a real address; suggestions appear, and picking one pins it. Typing
    quickly shows one request per pause in the Network tab, not one per
    keystroke. "7109 park ave" suggests "71-09 Park Avenue, Queens, …
    11365" first.
  - Save two addresses, reload, and focus the empty address field: both
    appear under "Recent", the last saved first. Arrow to one and press
    Enter twice; it saves with no geocode request in the Network tab.
  - Imprecise device location: in the DevTools console, run
    `navigator.geolocation.getCurrentPosition = (ok) => ok({ coords: { latitude: 40.7484, longitude: -73.9857, accuracy: 850 } })`,
    then click "Use my location". No `PUT` appears in the Network tab; the
    panel shows the pin inside an 850 m circle with "Save this location"
    focused. Press Enter: one `PUT`, and the saved line says "accurate to
    about 850 m". Repeat with `accuracy: 40`: it saves straight away.
  - Pick an address, drag the pin onto the building's entrance, and save:
    the request body in the Network tab holds the dragged point, and the
    saved line says "pin adjusted". On a phone (or the browser's device
    mode), drag the pin with a finger.
  - Copy a place's link from Google Maps in a browser and paste it into the
    address field: the option shows that place's coordinates, Enter pins
    it on the map, and the Network tab shows no geocode request.
  - Submitting `{"latitude":91,"longitude":0}` and malformed JSON returns
    `400` `VALIDATION_ERROR`; a signed-out call to either route returns `401`.
- In the browser: trigger every arrow in **UI states**; stop the dev server
  and save to confirm the error state keeps the pending point and saving
  again works once it is back.
- Double-click "Save this location": the Network tab shows one save.
- Keyboard only: type part of an address, arrow to a suggestion, press
  Enter, then save it; then enter coordinates and save them, without a
  mouse. A screen reader announces the suggestion count and the
  highlighted suggestion.

## Constraints & decisions
- The routes use the Auth.js database session as the source of identity;
  client-supplied user ids are never accepted.
- Locations are stored in Upstash Redis, the one cloud dependency without a
  local stand-in; see [ADR-0012](../../adr/0012-upstash-redis-cloud-dependency.md).
- Address lookup is a seam: a bundled NYC fixture by default, Photon when
  `GEOCODER_PHOTON_URL` is set. Photon is used because it permits
  search-as-you-type and Nominatim does not. The server makes the provider
  request, caches it, and spaces requests; see
  [ADR-0016](../../adr/0016-address-lookup-provider.md).
- The hyphenated search runs on the server rather than asking users to type
  the hyphen, because users in an emergency type what they remember. It
  costs a second provider request only for text starting with 4 or 5
  digits, and both requests share the cache and the request spacing. Only
  exact house-number matches move ahead, so a non-Queens "12345 Main St"
  still finds its own address ahead of near misses from the hyphenated
  search. The 3-digit Queens form ("1-15 50th Ave",
  typed "115") is not covered, because too many ordinary addresses start
  with 3 digits.
- Recent addresses stay in the browser rather than on the server, so no new
  route, table or migration is needed, and a home address never leaves the
  device for this feature. The cost is that the list doesn't follow the
  user to another device; that is what saved places would cover. The list is
  keyed by the signed-in user's id, which the page passes to the component,
  so two accounts on one browser don't see each other's addresses. The id is
  only a storage key; no request sends it.
- Coordinates and links are read in the browser, so a pasted point costs no
  request. Short links are not followed: resolving one means the server
  fetching a URL the user supplied, which would let anyone make the server
  request arbitrary addresses. Both coordinate numbers need a decimal point
  so that a Queens house number being typed ("71 09") is never mistaken for
  coordinates; real coordinates almost always have decimals.
- An imprecise device location is shown, not saved, because the saved
  point is what responders and the nearby-incident search use. A laptop on
  Wi-Fi positioning can be off by a kilometre or more, and saving that
  silently would put the user somewhere they aren't. 100 m is roughly a
  city block either way; anything wider is worth a look. The user can still
  save it as is, so a poor fix never blocks them.
- The circle is the browser's reported radius, drawn as given. It is the
  browser's estimate, not a guarantee, so the wording says "about".
- The device lookup's options (timeout, cached-position age, no
  high-accuracy request) are unchanged; asking the device for GPS-level
  accuracy would change the SOS button and the map too.
- A dragged address pin keeps its address because the user moved it to a
  better spot at the same place, usually a few metres; dropping the label
  would hide what they searched for. The "pin adjusted" note keeps it
  honest that the point is no longer the provider's. Other pins have no
  label to keep, so a dragged one is simply a map pick.
- Only saved addresses are recorded, because a picked-but-unsaved
  suggestion may be the wrong building.
- Picking a suggestion still needs "Save this location". A suggestion can
  be the wrong building, and saving one by mistake would send help to the
  wrong place; the focus move makes the confirmation one more tap or Enter.
- No match is an empty `200`, not a `404`: an empty suggestion list is a
  normal state while typing.
- The panel's map is separate from the incident map, so a tap meant to open
  an incident pin can't move the user's location.
- The location prompt is tied to a user click because browsers penalize
  prompts on page load, and a user who denies it once may not be asked again.
- One current location per user, overwritten on each save. The server keeps
  no history, so nothing here supports a location trail. The browser's
  recent list holds at most the last 3 saved addresses, and no times.
- The method ("device", "address", "map", "coordinates", or "pasted" for
  coordinates entered in the address field) and the matched
  address are not stored on the server; nothing server-side needs them
  yet. Saved address labels are kept only in the browser's recent list.
- Latitude stops at ±85.05 because the Redis geo index only accepts
  latitudes within ±85.05112878; beyond that, the store rejects the write.
  The poles aren't a place anyone reports from.
- `triggerSosAlertSchema` still accepts ±90 because SOS doesn't write to the
  geo index. The two schemas stay separate; merging them changes the SOS
  feature and needs that spec's update.
- Geolocation requires a secure context, so it works on `localhost` and
  HTTPS but not on a plain-HTTP LAN address. The panel covers that case.
- Redis geo storage rounds coordinates to roughly 0.6 m precision, so a read
  back may differ slightly from what was sent.

## Out of scope
- Continuous background tracking and "walk home" mode — no spec yet.
- Saved places and turning a map tap back into an address — no spec yet.
- Removing one address from the recent list, or clearing it, from the UI;
  recent addresses that follow the user across devices — no spec yet.
- Degrees-minutes-seconds (`40°44'54"N`), plus codes, what3words, and
  following short map links — no spec yet.
- Moving the pin with the keyboard (arrow-key nudging) — no spec yet.
- Picking a location for a new incident report — there is no report form
  yet; it should reuse this panel when one is specified.
- Showing incidents on the map — see [incident-map](../incidents/incident-map.md).
- Using the location in an SOS alert — see [trigger-sos](../alerts/trigger-sos.md).
- Removing the location when the user goes offline — no spec yet.
