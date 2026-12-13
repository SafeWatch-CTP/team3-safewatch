---
type: feature
---
# An incident pin carries what happened on its face and how bad it is in its color and badge

## Why
A map holding fifty pins is scanned, not read. A user looking at it is asking
two questions in order: what kind of thing is this, and how bad is it. A pin
whose whole face is one severity letter answers the second question and leaves
the first to the popup, so finding "the fire" means opening pins one at a
time. Putting the category's glyph on the face answers the first question at a
glance, and severity stays readable as the pin's color with its letter kept as
a small badge, so nothing is lost in the trade.

## Where it lives
- `apps/web/app/_components/incident-map-model.ts`: `SEVERITY_PIN` (the label,
  letter and color per severity), `FACILITY_PIN` with the `FACILITY_GLYPH`
  symbols and `facilityGlyphSvg`, `USER_PIN`, `pinName`, and the
  `CATEGORY_GLYPH` table with `categoryGlyph` and `categoryGlyphSvg`
- `apps/web/app/_components/category-glyph.tsx`: the same glyphs rendered as
  React (`CategoryGlyph`, `FacilityGlyph`), for the map popups, the facility
  key and switch, and the incident detail page
- `apps/web/app/_components/incident-map-leaflet.tsx`: `categoryIconSvg` and
  its per-category cache, `severityLetter`, and `pinIcon`
- `apps/web/app/globals.css`: `.incident-pin`, `.incident-pin__dot`,
  `.incident-pin__badge` and `.incident-pin__name`
- `tests/unit/incident-map-model.test.ts`: the severity table's contrast and
  distinctness, and the accessible name
- `docs/specs/incidents/incident-map.md`: the map the pins sit on, their
  keyboard order, and what their popups say

## Behavior

**The pin**
- An incident pin is a filled circle 28px across, with a 2px white border and
  a 1px dark outer edge, so it stands out on any tile. Leaflet positions icons
  in pixels, so the pin's size is set in pixels and its text in rem.
- The fill is the incident's severity, from one table of four colors:
  critical, high, medium and low. Every fill clears 4.5:1 against the white
  glyph drawn on it.

**The face: category**
- The face carries a glyph for the incident's category, in white. One glyph
  per `IncidentCategory` value in the database schema:

  | Category | Glyph |
  |---|---|
  | `CRIME` | shield with an alert mark |
  | `FIRE` | flame |
  | `MEDICAL` | heart with a pulse line |
  | `SEVERE_WEATHER` | cloud with lightning |
  | `TRAFFIC_HAZARD` | car |
  | `CIVIL_UNREST` | group of people |
  | `OTHER` | question mark in a circle |
  | `UNCATEGORIZED` | question mark in a circle |

- A category added to the schema and not listed above falls back to the
  question-mark glyph. A pin is never blank and never prints a raw enum value.
- One table of glyph artwork serves the pins, the map popups and the incident
  detail page, so a category cannot be drawn one way on the map and another
  way on the page that opens from it.
- Each glyph's markup is produced once and reused for every pin of that
  category, so a map of fifty pins builds eight glyph strings at most.

**The badge: severity**
- A 12px white circle sits at the pin's top right, overhanging the edge by
  3px, carrying the severity's first letter (C, H, M, L) in the body text
  color. It has a white border and a 1px dark outer ring, the same edge
  treatment the pin itself uses.
- **Severity is not carried by color alone.** The badge's letter is that
  second channel, so the four severities are told apart in greyscale and by a
  reader who cannot separate the hues. The letter is the same one the
  severity table names, so a pin and any text about it always agree.
- The badge does not take pointer events, so a click or tap anywhere on the
  pin, badge included, opens the pin rather than landing on the badge.
- There is no visible severity key on the map. The letter is on every pin, so
  the meaning travels with the pin instead of needing a card in the corner.

**What assistive technology gets**
- The pin's accessible name is "<Severity> severity: <title>", for example
  "Critical severity: Building fire". It leads with severity, so a user
  tabbing through pins hears the most important thing first.
- The glyph and the badge are both `aria-hidden`, so the name is not read
  twice and no decorative part of the pin is reachable.
- Leaflet makes the icon element itself the button, so the name is text inside
  the pin, visually hidden rather than removed.

**The other pin types**
- A facility pin is the same circle in its facility type's color with that
  type's symbol on its face (a siren, a fire extinguisher, a medical cross),
  and no badge. No facility symbol is the glyph of an incident category, and
  a badge still means "this is an incident".
- The user's own pin is a letterless, glyphless dot in its own color, 34px
  across, so it cannot be mistaken for either.

**Focus and hit area**
- Focus is an `outline` with an offset, outside the pin and its badge, in the
  accent, per [design-system](../design-system.md). It is a different shape
  and color from both the pin's white border and the badge's ring.
- A pin's hit area is its 28px circle. That is under the 44px touch target a
  pointer user deserves, and is the same known deviation
  [design-system](../design-system.md) records for the rest of the app.

## Examples

| State / input | Behavior |
|---|---|
| A CRITICAL `FIRE` incident | Dark red circle, white flame on its face, white "C" badge at its top right |
| A LOW `MEDICAL` incident | Blue circle, white heart-and-pulse glyph, white "L" badge |
| Two `FIRE` incidents of different severity | Same glyph, different fill color and different badge letter |
| Two different categories at the same severity | Same fill color and badge letter, different glyph |
| The map in greyscale (printed, or color-blind simulation) | The four severities are still told apart by their badge letters |
| An incident whose category is not in the table | Question-mark glyph; the pin still renders and still carries its badge |
| Fifty pins across eight categories | Eight glyph markups are built; every pin after the first of its category reuses one |
| Tab to a pin | Announced "Critical severity: Building fire, button"; neither the glyph nor the badge is announced |
| Tab to a pin | The focus outline sits outside the pin and its badge, in the accent |
| Tap the badge on a phone | The pin opens, the same as tapping its middle |
| A facility pin beside an incident pin | Only the incident pin has a badge; the two symbols never match |
| The user's own location pin | A plain dot: no glyph, no badge, no letter |

## Verify
- `pnpm vitest run tests/unit/incident-map-model.test.ts`: the four severity
  entries have distinct colors and distinct letters, every fill clears 4.5:1
  against white, and the pin's accessible name names the severity.
- The same run covers the glyph table: its keys equal `IncidentCategory` in
  the schema, every entry has at least one drawable node, no two categories
  share artwork except `OTHER` and `UNCATEGORIZED`, an unknown category falls
  back to the question mark, and the markup a pin is handed is well formed and
  carries the category's own nodes.
- With `pnpm dev` running and incidents seeded, at `http://localhost:3000`:
  - Zoom out until the city fills the frame: the categories are still
    distinguishable without opening anything.
  - In DevTools, apply a greyscale filter to the page: the four severities are
    still told apart by their badge letters.
  - Open DevTools and confirm one `<svg>` shape per category on screen, not
    one per pin.
  - Seed an incident in every category and confirm no pin is blank and no pin
    prints an enum value.
  - **Keyboard only:** Tab to a pin and confirm the focus outline is outside
    the badge and not mistakable for it.
  - **Screen reader (NVDA or VoiceOver):** confirm a pin reads as
    "<Severity> severity: <title>, button" and that nothing reads the glyph
    or the badge.

## Constraints & decisions
- The face carries the category and not the severity because the category is
  the thing a user scans for ("is that a fire or a flood?"). Severity is the
  second question, and a badge is where a second answer belongs.
- Severity keeps a letter rather than moving to a ring around the pin. A ring
  carrying severity as color plus width was specified and not built: it frees
  the face the same way, but it grows the pin's footprint at the zoom where
  pins already collide, it needs a key on screen to explain four unlabelled
  colors, and width differences of a few pixels are the weakest second
  channel of the three. The badge keeps the letter that already worked and
  costs no footprint. The ring remains a real alternative, not a rejected
  idea: see Out of scope.
- The badge's letter is 8px, which is small, and is a deliberate trade: it is
  a confirmation for a user who is already looking at one pin, not something
  to be read across the map. Color does the scanning; the letter settles it.
  If it proves unreadable, the answer is a larger badge, not dropping the
  letter, because the letter is what keeps severity off color alone.
- Glyph markup is cached per category rather than per pin. The glyphs are
  static and there are eight of them, so building one per pin would repeat
  identical work fifty times on every render.
- The glyph artwork is Lucide's, inlined in `incident-map-model.ts` as node
  data under its ISC licence rather than imported as `lucide-react`
  components. A pin is handed to Leaflet's `divIcon` as a markup string, and
  the only way to turn a React element into a string in the browser is
  `react-dom/server`, which then ships the whole server renderer to every
  visitor for the sake of eight static strings. Holding the artwork as data
  gives both the string and the React element from one source. The app's own
  `Icon` masks a PNG and cannot produce either, and the PNG set has no
  category glyphs: see the icon boundary in
  [design-system](../design-system.md).
- Pins use `L.divIcon` with CSS rather than Leaflet's default image marker, so
  the bundler's broken default icon path is avoided and the pin's name can be
  text inside the button.
- The pin element is Leaflet's own marker icon, which Leaflet moves with a
  transform. `.incident-pin` sets `position: relative` so it is the badge's
  containing block explicitly, rather than relying on the transform to make
  it one.

## Out of scope
- A ring around the pin carrying severity as color and width. It is the
  alternative this spec decided against for now, and it has no spec of its
  own; reviving it is a change to this one.
- What a pin's popup says, the pins' keyboard order, and the facility key:
  see [incident-map](./incident-map.md).
- The facility layer and its colors: see
  [nearby-emergency-services](../location/nearby-emergency-services.md).
- The user's own location pin and the recenter on save: see
  [location-on-map](../location/location-on-map.md).
- Clustering dense pins. No spec yet, and clustering needs its own answer for
  how a cluster shows the categories and severities inside it.
- Forced-colors (Windows high contrast) tuning, where a system palette
  replaces both the fill and the badge: no spec yet, here or in
  [incident-map](./incident-map.md).
- A 44px hit area for pins, which is part of the app-wide touch target
  deviation in [design-system](../design-system.md).
