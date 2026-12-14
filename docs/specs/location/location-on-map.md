---
type: feature
---
# The home map pins the user's saved location and keeps it there

## Why
The home map shows where incidents are, but not where the user is, so
"0.3 mi away" means nothing on screen. Once a user has set a location — from
their device or by typing an address — a pin marks it on the map and stays
there, and the map opens around it. The pin is the answer to "where am I on
this map", and it does not move while the user pans or zooms around it. It
changes only when the user sets a new location or asks the map to find
them.

## Where it lives
- `apps/web/app/page.tsx`: reads the saved location on the server so the pin
  is on the first paint, and passes it to the map screen
- `apps/web/app/_components/map-screen.tsx`: passes the saved location to
  the map
- `apps/web/app/_components/incident-map-leaflet.tsx`: the pin, its label,
  the one-time recentre, and the locate button that moves the pin
- `apps/web/app/_components/incident-map-model.ts`: the pin's accessible
  name, its icon description, and `initialView`'s opening view
- `apps/web/app/_components/location-picker.tsx`: dispatches
  `safewatch:location-updated` when a save succeeds, and opens the panel on
  `safewatch:open-location-panel`
- `apps/web/app/globals.css`: the pin's styles
- `packages/domain/src/queries/location.ts`: `getSavedLocation`, the read
  that tolerates an unreachable store
- `packages/redis/src/geo.ts`: `getUserLocation`, the saved point

## Behavior
**The pin**
- With a saved location, the map shows one pin at it: a blue dot with a
  white border, larger than the incident and facility pins (circles with a
  glyph or symbol) and carrying neither, so it is never read as one of them.
- The pin pulses: a blue ring grows out of it and fades, about every two
  seconds, so the eye finds it on a busy map. The ring is drawn behind the
  dot and never covers it. Under `prefers-reduced-motion: reduce` the pulse
  stops and the pin is a still dot, per
  [design-system](../design-system.md).
- The pin's accessible name is "Your location". It is a button like the
  other pins; activating it opens a popup reading "Your location" with the
  coordinates and a "Change location" button that opens the location panel.
- With no saved location, there is no pin and nothing is announced until
  the locate button finds the device.
- The pin is drawn above incident and facility pins, so it is never hidden
  by them.

**Where it comes from**
- On page load the server reads the saved point with `getSavedLocation` and
  renders the map with it, so the pin is present on the first paint rather
  than appearing after hydration.
- Within a page visit, a successful save in the location panel dispatches
  `safewatch:location-updated`, and the pin moves to the new point. This is
  the same event the facility directions already listen for.
- The map's locate button ("Center the map on my location") moves the pin
  to the device point as well as flying the map there, so a tap always
  shows where the user is, with or without a saved location. It saves
  nothing: the saved location, the facility directions' origin and the
  feed are unchanged, and a reload puts the pin back on the saved point (or
  removes it, with none). If the device can't be located, the pin stays
  where it was and the button's error shows.
- If the Redis read fails, the map renders with no pin and the rest of the
  page is unaffected. A missing pin is never an error message.

**Locked, and what that means**
- With a saved location the map opens centred on the pin at zoom 13. With
  none it fits the incident pins, as
  [incident-map](../incidents/incident-map.md) describes.
- The map recentres on the pin once more when a location is saved during this
  page visit, at zoom 15 — closer than the opening view, because a save is a
  deliberate action rather than an arrival.
- After that the user pans and zooms freely. The map never recentres itself
  on the pin again, and the pin never follows the viewport: it stays at its
  coordinates.
- The pin is not draggable. Moving it is a save, and saves go through the
  location panel, so there is one way to change the saved point.

## Examples

| State / input | Behavior |
|---|---|
| Signed in, no location saved | No pin; the map fits the incidents |
| Signed in with a saved location, page load | Pin at the saved point on first paint; the map opens centred on it at zoom 13 |
| A saved location, and incidents 200 miles away | The map still opens at zoom 13 on the pin; the far incidents are off-screen until the user zooms out |
| "Use my location" succeeds | Pin appears at the device point; map flies to it at zoom 15 |
| Type an address, then "Save this location" | Pin moves to the matched point; map flies to it at zoom 15 |
| Pan 50 miles away after saving | Pin stays at its coordinates; the map does not snap back |
| Zoom out to the whole state | Pin stays at its coordinates, still drawn above other pins |
| Save a second location in the same visit | Pin moves to the new point; map flies to it once |
| Tab to the pin | Announced as "Your location, button" |
| Activate the pin, then "Change location" | The location panel opens |
| Redis unreachable on page load | No pin; incidents, facilities and the location panel all still work |
| Reduced motion is on | The pin is there, the same size, and does not pulse |
| Saved location, then facilities turned on | Facility fit still runs; the pin stays where it is |
| No saved location; tap the locate button and allow location | Pin appears at the device point; map flies to it at zoom 15; nothing is saved |
| Saved location at home; tap the locate button elsewhere | Pin moves to the device point; reload puts it back at home |
| Tap the locate button; location denied or times out | Pin unchanged; "Your device location isn't available right now." |

## Verify
- `pnpm vitest run tests/unit/incident-map-model.test.ts`: the pin's
  accessible name, and that its icon is distinct from every severity and
  facility icon.
- `pnpm vitest run tests/integration/user-location.test.ts`: a saved
  location reaches the page; a Redis failure yields no pin and no error.
- With `pnpm dev` running, at `http://localhost:3000`:
  - Save a location by address: the pin appears and the map flies to it.
    Pan away, zoom out, and confirm the map never snaps back.
  - Reload: the pin is there before the map finishes settling, centred, at a
    zoom where streets are named.
  - Tap the locate button and allow location: the pin moves to the device
    point. Reload: it is back on the saved location.
  - **Keyboard only:** Tab to the pin, press Enter, confirm focus lands on
    the popup title, and that "Change location" opens the panel.
  - **Screen reader:** confirm the pin reads as "Your location, button".
  - **Reduced-motion pass:** turn on Reduce Motion in the OS and reload:
    the pin is still there and no longer pulses.
  - Stop the Redis service and reload: no pin, no error, everything else
    works.

## Constraints & decisions
- The pin opens on the saved location. It is not a live GPS trace: nothing
  watches position, and the only permission request is the one the locate
  button already makes when tapped. Setting a location stays a deliberate
  user action, per [user-location](./user-location.md).
- The locate button moves the pin without saving. A pin that stayed on the
  saved point while the map flew somewhere else left a user with no saved
  location looking at a map with no dot on it, and saving from the locate
  button would be a second way to set the location.
- A saved location decides the opening view, rather than the incident fit.
  Fitting every pin can span a whole state, and at that zoom the user's own
  pin is a speck among the incident pins — which is exactly what the first
  build of this behavior did. Zoom 13 is a compromise: the pin is
  unmistakable, and incidents within a few miles stay in frame. A user with
  no saved location still gets the incident fit, so nothing is lost.
- The pin is not draggable. `user-location.md` deliberately has one way to
  set a location, and a draggable pin on the incident map would be a second
  one, with a tap meant for an incident pin able to move the user's point.
- The saved point lives in Redis (ADR-0012), which is a cloud dependency, so
  every read here tolerates failure rather than taking the page down with
  it.

## Out of scope
- An accuracy circle around the pin: the imprecise-device case is handled in
  the location panel, see [user-location](./user-location.md). No spec
  covers drawing accuracy on the incident map.
- Distance from the pin to each incident ("0.3 mi away"): no spec yet.
- Live position updates while the page is open: no spec yet.
- Sharing the location with other users or with responders: see
  [trigger-sos](../alerts/trigger-sos.md).
