---
type: feature
---
# A user sets their location from the device or by typing an address

## Why
The map, the SOS alert, and the nearby-incident search all need to know where
the user is. The device's location is the fastest source, but permission can
be denied, the request can time out, or the device may have no GPS. A user in
any of those situations can still set their location by typing a street
address, or by pasting coordinates or a map link into the same field. In an
emergency, typing a full address is too slow, so the field suggests matches as
the user types.

## Where it lives
- `apps/web/app/api/v1/location/route.ts` (`PUT`)
- `apps/web/app/api/v1/geocode/route.ts` (`GET`, address lookup)
- `apps/web/app/_components/location-picker.tsx` (the bar: the address field,
  the device button, and every status it can be in)
- `apps/web/app/_components/address-combobox.tsx` (the address field with its
  suggestion list, in its `bar` variant here)
- `apps/web/app/_components/picked-point.ts` (the picked point and the saved
  line for each method)
- `apps/web/app/_components/location-request.ts` (`putLocation`, the save
  request with its timeout)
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
- `packages/domain/src/queries/location.ts` (`saveUserLocation`,
  `getSavedLocation`)
- `packages/services/src/geocode.ts` (`searchAddresses`, the provider seam) and
  `packages/services/src/data/nyc-geocode-sample.json` (the local fixture)
- `packages/redis/src/geo.ts` (`updateUserLocation`, `getUserLocation`)

## Behavior

**The bar**
- The whole control is one bar floating over the map: a pin glyph, the
  address field, and a "Use my location" button. There is no panel to open
  and nothing else to reveal.
- The field's label is "Street address", visually hidden because the field
  is the only one in the bar; its placeholder is an example address. A
  submit button named "Find" is in the DOM but visually hidden, so the
  control still submits from the keyboard. It is out of the Tab order:
  Enter in the field submits, and Tab from the field goes straight to "Use
  my location", so a sighted keyboard user never lands on a stop they
  cannot see.
- The map's own location pin carries a "Change location" button. There is no
  panel for it to open, so it moves the cursor into this field; see
  [location-on-map](./location-on-map.md).

**The device**
- The browser asks for location only after the user presses "Use my
  location". Nothing asks on page load.
- The device request uses a 10-second timeout. Permission denied, timeout,
  position unavailable, and an unsupported browser each show one line saying
  why, ending "Type an address instead."
- A lookup the user walked away from is ignored: a result that arrives after
  the user has started saving something else never replaces it.
- **Imprecise device locations.** The browser reports how accurate a device
  location is, as a radius in metres. A location accurate to 100 m or better
  saves straight away. Anything less precise, or with no reported accuracy,
  is not saved silently:
  - Nothing is sent. A note reads "Your device's location is only accurate
    to about 850 m, so it hasn't been saved.", or "Your device didn't report
    how accurate its location is, so it hasn't been saved." when there is no
    reading.
  - The note carries "Save it as is", which saves the device's point. The
    saved line reads "Using your device location, accurate to about 850 m".
  - Typing an address instead replaces it, as any pick does.
  - Accuracy is shown rounded up: to the next 10 m below 1 km ("about 850
    m"), to the next 0.1 km from 1 km ("about 1.3 km").

**The address field**
- Suggestions appear once the field holds at least 3 characters and the user
  has paused typing for 300 ms. A newer keystroke cancels the request for
  older text, so stale suggestions never replace newer ones. While a request
  is pending the list shows "Searching…"; with no matches it shows "No
  matches"; a failed request shows its message and typing again retries.
- The field is an ARIA combobox: Down and Up move through the suggestions,
  Enter picks the highlighted one, Escape closes the list, and a polite live
  region announces how many suggestions there are. Clicking or tapping a
  suggestion picks it. Focus stays in the field, so the highlighted
  suggestion is drawn with an accent outline inside its row as well as a
  tint: the tint alone is 1.22:1 on white and disappears in forced colours.
- **Picking saves.** Choosing a suggestion, pressing Enter with one
  highlighted, or pressing Enter with none highlighted (which takes the top
  match) sends the save immediately. The field and its list are the
  choosing, so there is no second button to confirm what was just tapped.
- After a successful save the field shows the place that was saved — the
  matched address, or the coordinates when there is no label — rather than
  whatever was typed to find it.
- **Recent addresses.** When the field has focus and is empty, the list
  shows up to 3 addresses this user recently saved, newest first, under a
  "Recent" heading. They work like suggestions: the same keys, the same
  click. Picking one makes no lookup request. The live region announces how
  many there are. With none stored, nothing is shown.
- An address enters the recent list only when a location chosen by address
  is saved successfully. Saving an address already in the list moves it to
  the top, and the oldest drops off after 3. Coordinates, map links and
  device locations are not recorded.
- The list is kept in the browser's `localStorage`, separately for each
  user, and is never sent to the server. If storage is unavailable or holds
  anything invalid, the bad entries are ignored and the field behaves as if
  nothing was stored.
- **Coordinates and map links in the field.** If the field holds coordinates
  or a map link instead of an address, the browser reads the point from it
  and sends no lookup request. The list offers one option, "Use coordinates
  40.7484, -73.9857". Picking it, or pressing Enter, saves that point. The
  saved method reads "Using the coordinates you entered". Recognized forms:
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

  Coordinates outside the saveable range show "Latitude must be between
  -85.05 and 85.05." A short link (`maps.app.goo.gl`, `goo.gl`) shows "Short
  links can't be read here. Open the link, then copy the coordinates or the
  full link from the address bar." Any other link without coordinates shows
  "This link has no coordinates in it. Paste coordinates like 40.7484,
  -73.9857, or type the address."
- The whole control is usable by keyboard: there is no pointer-only way to
  set a location.

**Address lookup**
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
  lookup took too long. Try again."
- A failed or empty lookup changes nothing: the previously saved location
  and the typed text both stay.

**Saving**
- `PUT /api/v1/location` saves the current user's location. The server
  derives the user via the identity seam (see [auth](../auth.md)); the body
  never contains a user id. Every way of picking a point saves through this
  route with the same payload.
- The payload is validated with `updateLocationSchema`: `latitude` is a number
  from −85.05 to 85.05 and `longitude` is a number from −180 to 180, both
  inclusive and both required. Strings are not coerced.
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
- The exact saved point is shown as small print under the bar, so a user can
  read or copy it.
- A successful save announces the method and the point to assistive
  technology — "Using your device location", "Using the address you
  entered", or "Using the coordinates you entered" — without repeating on
  screen what the field already shows.
- A successful save notifies the map, which moves the user's pin and uses
  the point as the directions origin; see
  [location-on-map](./location-on-map.md) and
  [nearby-emergency-services](./nearby-emergency-services.md).
- The component shows the server's `error.message` when a save fails. A
  network failure (no response at all) shows "Couldn't reach the server" and
  lets the user retry. A save that gets no answer within 10 seconds is
  abandoned with "The server took too long to answer". Saving never lasts
  forever.
- A failed save of a precise device location offers "Retry", which sends the
  same point again. A failed address or coordinate save leaves the field as
  it is, so the user picks again without starting over.
- One click, one save: a second click or Enter press while a save is in
  flight sends nothing, even if it lands before the control re-renders as
  disabled.

## UI states

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> locating: press "Use my location"
  locating --> saving: position accurate to 100 m or better
  locating --> error: position less accurate (note with "Save it as is")
  locating --> error: denied / timeout / unavailable / unsupported
  idle --> finding: Enter with no suggestion highlighted
  finding --> idle: no match / failure (message shown)
  finding --> saving: top match
  idle --> saving: pick a suggestion, a recent address, or pasted coordinates
  saving --> saved: 200
  saving --> error: 400 / 401 / 500 (server message)
  saving --> error: network failure
  saving --> error: no answer within 10 s
  saving --> saving: second click / Enter (ignored)
  error --> saving: "Save it as is" / "Retry"
  error --> saving: pick an address instead
  saved --> locating: press "Use my location" again
  saved --> saving: pick another address
```

The component holds a single `status` value rather than separate booleans, so
"saving" and "error" cannot be true at once. The pending point (its
coordinates, which method produced it, and the matched address if any) is held
next to `status`. Which controls show, and whether they are disabled, is
derived from those two, not stored.

| Status | What the user sees |
|---|---|
| idle | The bar: the address field and "Use my location" |
| locating | "Finding your location…"; the device button is disabled |
| finding | "Looking up that address…"; the rest of the bar stays usable |
| saving | "Saving your location…"; the field is disabled |
| saved | The saved place in the field, and the exact point as small print under the bar |
| error | The message, with "Save it as is" for an imprecise device fix or "Retry" for a failed precise one |

## Examples

| State / input | Behavior |
|---|---|
| User allows location | `PUT` sends device coordinates; 200; the point appears under the bar |
| Device reports accuracy 35 m | Saved straight away |
| Device reports accuracy 100 m | Saved straight away (100 m counts as precise) |
| Device reports accuracy 850 m | Nothing sent; the note and "Save it as is" |
| Then press "Save it as is" | `PUT` sends the device point; "Using your device location, accurate to about 850 m" |
| Device reports accuracy 1234 m | "about 1.3 km" |
| Device reports no accuracy | Not saved; the "didn't report how accurate" note |
| User denies location | A note giving the reason, ending "Type an address instead." |
| Type "350 5th" (Photon) and pause | One request; up to 5 suggestions, the Empire State Building among them |
| Pick that suggestion | Saved immediately; the field then reads the matched address |
| Type "350 5th Ave, New York" and press Enter with nothing highlighted | The top match is saved |
| Type "emp" (local fixture) | Suggestion "Empire State Building, …"; `source: "sample"` |
| Type "zzzz nowhere" | 200 with `results: []`; "No matches"; the previous location stays saved |
| Type "ab" | No request; sent directly, the route returns 400 `VALIDATION_ERROR` |
| Type "7109 park ave" (Photon) | "71-09 Park Avenue, Queens, New York 11365" first; other 7109 addresses follow |
| Type "350 5th ave" (Photon) | A Manhattan and a Brooklyn "350 5th Avenue" read "…, Manhattan, New York" and "…, Brooklyn, New York" |
| Focus the empty field after saving two addresses | "Recent" list with both, the last saved first; no request |
| Arrow to a recent address and press Enter | Saved; no lookup request |
| Save a fourth address | The oldest of the first three drops off the recent list |
| A different user signs in on the same browser | Their recent list is empty |
| `localStorage` holds malformed JSON for the list | No recent list; suggestions work as usual |
| Paste "40.7484, -73.9857" | One option "Use coordinates 40.7484, -73.9857"; no lookup request |
| Press Enter on it | Saved as "Using the coordinates you entered" |
| Paste a Google Maps place link | The option uses the place's pin, not the view position |
| Paste `https://maps.apple.com/?ll=40.7484,-73.9857&q=Empire` | The option uses 40.7484, -73.9857 |
| Paste `https://www.openstreetmap.org/#map=17/40.74844/-73.98566` | The option uses 40.74844, -73.98566 |
| Paste "89.5, 10.1" | "Latitude must be between -85.05 and 85.05."; no option, no request |
| Paste `https://maps.app.goo.gl/abc123` | The short-link message; no request |
| Paste `https://example.com/page` | The no-coordinates message; no request |
| Type "71 09 park" | Treated as an address (no decimal points), suggestions as usual |
| Type "350 5th ave" quickly | One request, for the full text, not one per keystroke |
| Photon down | 500 `INTERNAL_ERROR`; generic message; the device button still works |
| Press "Change location" on the map's pin | The cursor lands in the address field |
| Manual `{ latitude: 91, longitude: 0 }` | 400 `VALIDATION_ERROR`, nothing written |
| `{ latitude: 85.05, longitude: -180 }` | 200 (boundaries are inclusive) |
| `{ latitude: "40.7", longitude: 0 }` | 400 `VALIDATION_ERROR` (no coercion) |
| Body is not JSON | 400 `VALIDATION_ERROR` |
| Signed-out request to either route | 401; nothing is looked up or written |
| Upstash env vars unset | 500 `INTERNAL_ERROR`; generic message only |
| Dev server stopped, user picks an address | "Couldn't reach the server"; picking again works once the server is back |
| Server accepts the request but never answers | After 10 s: "The server took too long to answer" |
| Pick a suggestion twice quickly | One save request |
| Second save | Replaces the first; only one location per user is stored |

## Verify
- `pnpm vitest run tests/integration/user-location.test.ts` (uses an
  in-memory fake for `@project/redis`; no Upstash account needed). Covers
  the save route and `getSavedLocation`, including an unreachable store.
- `pnpm vitest run tests/integration/geocode.test.ts`: signed-out 401, bad
  query 400 (short, long, half a bias point), fixture prefix suggestions and
  an empty result, and, with `fetch` mocked, Photon results mapped to labels
  and filtered to the US, the rounded bias sent, a provider failure (500), a
  cached repeat that makes no second provider request, two lookups in a row
  spaced at least 200 ms apart, the hyphenated Queens search and its
  ordering, no second search for text that is already hyphenated, a failed
  second search failing the lookup, and the borough in place of "New York"
  in labels.
- `pnpm vitest run tests/unit/coordinate-input.test.ts`: every recognized
  form in **Examples**, the place pin preferred over the view position,
  out-of-range coordinates, short links, links without coordinates, and
  address text (including whole-number pairs) left alone.
- `pnpm vitest run tests/unit/picked-point.test.ts`: the saved line for each
  method, which device locations count as imprecise (over 100 m or
  unreported), and the rounded accuracy wording.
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
  - Deny location permission, then set the location by a fixture address.
    The save returns `200` and the point appears under the bar.
  - With `GEOCODER_PHOTON_URL=https://photon.komoot.io/api` set, type part
    of a real address; suggestions appear, and picking one saves it. Typing
    quickly shows one request per pause in the Network tab, not one per
    keystroke. "7109 park ave" suggests "71-09 Park Avenue, Queens, …
    11365" first.
  - Save two addresses, reload, and focus the empty field: both appear under
    "Recent", the last saved first. Arrow to one and press Enter; it saves
    with no geocode request in the Network tab.
  - Imprecise device location: in the DevTools console, run
    `navigator.geolocation.getCurrentPosition = (ok) => ok({ coords: { latitude: 40.7484, longitude: -73.9857, accuracy: 850 } })`,
    then press "Use my location". No `PUT` appears in the Network tab; the
    note offers "Save it as is". Press it: one `PUT`. Repeat with
    `accuracy: 40`: it saves straight away.
  - Copy a place's link from Google Maps and paste it into the field: the
    option shows that place's coordinates, Enter saves it, and the Network
    tab shows no geocode request.
  - Submitting `{"latitude":91,"longitude":0}` and malformed JSON returns
    `400` `VALIDATION_ERROR`; a signed-out call to either route returns `401`.
- In the browser: trigger every arrow in **UI states**; stop the dev server
  and pick an address to confirm the error state and that picking again
  works once it is back.
- Pick a suggestion twice quickly: the Network tab shows one save.
- **Keyboard only:** type part of an address, arrow to a suggestion, press
  Enter, and confirm it saves, without a mouse. A screen reader announces
  the suggestion count and the highlighted suggestion.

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
- **There is one way to set a location: this bar.** Tapping the map to pick
  a point, dragging a pin, and a separate latitude/longitude form all
  existed and were removed. Each was a second path to the same write, and
  the map is now the whole home screen, where a tap meant for an incident
  pin could have moved the user's own point. Pasted coordinates cover the
  case the coordinate form existed for, in the field the user is already in.
- **Picking a suggestion saves it.** An earlier version pinned the pick and
  asked for a separate "Save this location". With the field and its list
  doing the choosing, that step asked the user to agree with what they had
  just tapped. A wrong pick is corrected by picking again, which costs the
  same as the confirmation did.
- The hyphenated search runs on the server rather than asking users to type
  the hyphen, because users in an emergency type what they remember. It
  costs a second provider request only for text starting with 4 or 5
  digits, and both requests share the cache and the request spacing. Only
  exact house-number matches move ahead, so a non-Queens "12345 Main St"
  still finds its own address ahead of near misses from the hyphenated
  search. The 3-digit Queens form ("1-15 50th Ave", typed "115") is not
  covered, because too many ordinary addresses start with 3 digits.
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
- The device lookup's options (timeout, cached-position age, no
  high-accuracy request) are shared with the SOS button and the map;
  asking the device for GPS-level accuracy would change those too.
- Only saved addresses are recorded, because a picked-but-unsaved
  suggestion may be the wrong building.
- No match is an empty `200`, not a `404`: an empty suggestion list is a
  normal state while typing.
- The location prompt is tied to a user press because browsers penalize
  prompts on page load, and a user who denies it once may not be asked again.
- One current location per user, overwritten on each save. The server keeps
  no history, so nothing here supports a location trail. The browser's
  recent list holds at most the last 3 saved addresses, and no times.
- The method ("device", "address", or "pasted" for coordinates entered in
  the address field) and the matched address are not stored on the server;
  nothing server-side needs them yet. Saved address labels are kept only in
  the browser's recent list.
- Latitude stops at ±85.05 because the Redis geo index only accepts
  latitudes within ±85.05112878; beyond that, the store rejects the write.
  The poles aren't a place anyone reports from.
- `triggerSosAlertSchema` still accepts ±90 because SOS doesn't write to the
  geo index. The two schemas stay separate; merging them changes the SOS
  feature and needs that spec's update.
- Geolocation requires a secure context, so it works on `localhost` and
  HTTPS but not on a plain-HTTP LAN address. Typing an address covers that
  case.
- Redis geo storage rounds coordinates to roughly 0.6 m precision, so a read
  back may differ slightly from what was sent.

## Out of scope
- Continuous background tracking and "walk home" mode — no spec yet.
- Saved places and turning coordinates back into an address — no spec yet.
- Removing one address from the recent list, or clearing it, from the UI;
  recent addresses that follow the user across devices — no spec yet.
- Degrees-minutes-seconds (`40°44'54"N`), plus codes, what3words, and
  following short map links — no spec yet.
- Picking a location for a new incident report — there is no report form
  yet; it should reuse this bar when one is specified.
- Showing the saved location on the map — see
  [location-on-map](./location-on-map.md).
- Showing incidents on the map — see [incident-map](../incidents/incident-map.md).
- Using the location in an SOS alert — see [trigger-sos](../alerts/trigger-sos.md).
- Removing the location when the user goes offline — no spec yet.
