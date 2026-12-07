---
type: feature
---
# An incident pin carries its severity as a ring around it

## Why
Every incident pin currently looks the same shape and says the same kind of
thing: a coloured circle with a letter in it. On a map holding fifty of them,
the letters are unreadable at a glance and the colour is doing all the work
anyway. Moving severity out to a ring around the pin frees the face of the pin
for what the incident *is*, and makes "how bad is it" readable at the zoom
where a user is actually scanning the map rather than reading one pin.

## Where it lives
- `apps/web/app/_components/incident-map-model.ts`: `SEVERITY_RING`, the ring
  width and colour per severity, and the pin's accessible name
- `apps/web/app/_components/incident-map-leaflet.tsx`: builds the pin's icon
  and renders the key
- `apps/web/app/globals.css`: the ring and pin styles
- `tests/unit/incident-map-model.test.ts`: the ring table's contrast and
  distinctness

## Behavior

**The ring**
- Each incident pin is drawn as a filled circle with a ring around it. The
  ring's colour is the incident's severity, using the same four colours the
  pins use today: critical, high, medium and low.
- The ring is outside the pin's face, separated from it by a thin white gap,
  so the two never read as one blended colour on a busy tile.
- **Severity is not carried by colour alone.** Ring width steps with
  severity — critical widest, low narrowest — so the four are told apart in
  greyscale and by a reader who cannot separate the hues. Width alone is not
  asked to do the whole job either; it is the second channel, not the only
  one.
- The ring has at least 3:1 contrast against both the white gap inside it
  and against map tiles, so it is visible as a shape and not only as a tint.
- Facility pins have no ring. A ring means "this is an incident, and this is
  how bad", so an unringed pin is never an incident.

**What the face carries**
- With severity on the ring, the face no longer prints the severity letter.
  Until category glyphs exist, the face is a plain filled circle in a single
  neutral colour, the same for every incident.
- The pin's accessible name is unchanged: "<Severity> severity: <title>",
  for example "Critical severity: Building fire". Nothing about the ring is
  announced separately, and no decorative part of the pin is readable by
  assistive technology.

**The key**
- A visible key names each severity beside a sample of its ring, so the
  ring's meaning is on screen rather than learned. It sits in the
  bottom-left corner of the full-screen map, below the facility key when
  that is open, in the same white card treatment.
- The key is present whenever there is at least one incident pin, and is not
  dismissible: it is the non-colour carrier of last resort, and a user who
  closed it would be left with four unexplained colours.

**Hit area and layout**
- The ring is part of the pin's icon, so the pin's clickable and focusable
  area grows with it. Every pin keeps a hit area of at least 44 px, whatever
  its ring width.
- The focus ring stays distinct from the severity ring: focus is an
  `outline` with an offset, outside the severity ring, in the accent, per
  [design-system](../design-system.md).

## Examples

| State / input | Behavior |
|---|---|
| A CRITICAL incident | Widest ring, critical colour, around a neutral face |
| A LOW incident | Narrowest ring, low colour, same face |
| Two incidents of different severity side by side | Rings differ in both colour and width |
| The map in greyscale (printed, or colour-blind simulation) | The four severities are still told apart by ring width |
| Tab to a pin | Announced "Critical severity: Building fire, button"; the ring is not announced |
| Tab to a pin | Focus outline sits outside the severity ring and is a different colour |
| A facility pin beside an incident pin | Only the incident pin has a ring |
| At least one incident is pinned | The severity key is on screen, naming all four |
| No incidents at all | No pins and no severity key |
| Facility key open and severity key shown | Both sit bottom-left, stacked, neither covering the middle of the map |
| Pin tapped on a phone | The whole pin including its ring is one target, at least 44 px |

## Verify
- `pnpm vitest run tests/unit/incident-map-model.test.ts`: the four ring
  entries have distinct colours **and** distinct widths, every ring colour
  clears 3:1 against the white gap, and the pin's accessible name still
  names the severity.
- With `pnpm dev` running and incidents seeded, at `http://localhost:3000`:
  - Zoom out until the city fills the frame: the severities are still
    distinguishable without reading anything.
  - In DevTools, apply a greyscale filter to the page and confirm the four
    are still told apart.
  - Turn the facility layer on: the two keys stack in the bottom-left and
    neither covers the centre.
  - **Keyboard only:** Tab to a pin and confirm the focus outline is
    outside the severity ring and not mistakable for it.
  - **Screen reader:** confirm a pin reads as "<Severity> severity:
    <title>, button" and that nothing reads the ring.

## Constraints & decisions
- Severity moves to the ring rather than staying on the face because the
  face is wanted for the category, which is the thing a user scans for
  ("is that a fire or a flood?"). Severity is the second question, and the
  ring is where a second channel belongs.
- Ring width carries severity alongside colour. The design system's rule is
  that colour is never the only carrier, and losing the C/H/M/L letter
  removes the carrier the pins had. Width was chosen over a dashed or
  doubled ring because at pin size a dash pattern turns into a smudge.
- The key is not dismissible, unlike the facility key. The facility key
  explains three letters that are also printed on the control that turns
  them on; the severity key explains four colours that appear nowhere else.
- A neutral face is a deliberate placeholder, not a final design. It exists
  so this behaviour can land before category glyphs do; the ring is defined
  independently of whatever the face ends up carrying.

## Out of scope
- Category glyphs on the pin's face: no spec yet. This spec defines the
  ring and leaves the face to whatever spec introduces them.
- Clustering dense pins: no spec yet, and clustering would need its own
  answer for how a cluster shows the severities inside it.
- Rings on facility pins, or any other pin type.
- Forced-colors (Windows high contrast) tuning: no spec yet, here or in
  [incident-map](./incident-map.md).
