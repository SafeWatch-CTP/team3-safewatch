---
type: infrastructure
---
# Design system — tokens, surfaces, and interaction standards

Every screen draws from one palette, one set of surfaces, and one focus
standard. This is cross-cutting rather than a feature: a component that
invents its own blue, its own card, or its own focus ring is wrong even if it
looks fine in isolation, because the next screen will invent a different one.

## Where it lives

- `apps/web/app/globals.css` — the token block. Tailwind v4 generates every
  `bg-*`, `text-*`, `border-*`, `ring-*` and `outline-*` utility from the
  `--color-*` entries inside `@theme inline`. There is no `tailwind.config`.
- `apps/web/app/layout.tsx` — the page shell: width, gutters, nav clearance
  at each breakpoint, and the page's flat white ground.
- `apps/web/components/icon.tsx` — renders a monochrome PNG as a CSS mask so
  the glyph takes `currentColor`.
- `apps/web/components/bottom-nav.tsx` — the primary nav: a dock along the
  bottom on phones, a full-height rail down the left side from 768px. The
  gradient, the top edge highlight, and the active-tab backing.
- `apps/web/components/bottom-sheet.tsx` — the sheet, pinned to the bottom on
  phones and centered from 768px. Its `tone` picks which of the two surfaces
  below it paints.

## The tokens

| Token | Value | Used for |
|---|---|---|
| `--color-bg` | `#ffffff` | page |
| `--color-surface` | `#ffffff` | rows, fields, chips |
| `--color-panel` | `#e9edff` | the frosted panel a screen's content sits in |
| `--color-dial` | `#c7d3ed` | the SOS dial, a step deeper than `panel` |
| `--color-neutral` | `#f2f2f7` | a label that is neither a control nor an alarm: the community-report pill |
| `--color-neutral-fg` | `#3a3a3c` | text on `neutral` (10.2:1) |
| `--color-border` | `#dfe4ff` | hairlines |
| `--color-fg` | `#0f172a` | body text |
| `--color-muted` | `#4e5b76` | supporting text |
| `--color-accent` | `#3658e7` | actions |
| `--color-accent-strong` | `#263b98` | hover/pressed |
| `--color-accent-deep` | `#1d317f` | emphasis text on tints, gradient end, the nav, map chrome |
| `--color-accent-light` | `#93c5fd` | a mark on `accent-deep`: the map's locate control |
| `--color-tint` | `#e2e8ff` | accent fills |
| `--color-scrim` | `#0f172a` | ordinary modal backdrops |
| `--color-scrim-alert` | `#101a3a` | the SOS backdrop |
| `--color-success` | `#16a34a` | — |
| `--color-danger` | `#dc2626` | SOS only |
| `--color-sos-hot` | `#ff4d4d` | the lit top of the SOS face |
| `--color-sos-shade` | `#991b1b` | the shaded bottom of the SOS face |
| `--color-nav-deep` | `#0a1742` | the bottom of the nav dock's gradient |
| `--color-rel-tint` | `#e2e8ff` | every contact row's badge and avatar fill |
| `--color-rel-deep` | `#1d317f` | every contact row's badge text, edge, initials |
| `--color-alert-emergency` | `#ff8fa3` | alert-feed severity — pale rose |
| `--color-alert-critical` | `#ff9f6b` | alert-feed severity — pale orange |
| `--color-alert-warning` | `#ffd98e` | alert-feed severity — pale gold |
| `--color-alert-info` | `#8ecbff` | alert-feed severity — pale sky |
| `--color-alert-emergency-ink` | `#be123c` | the same rose at text depth |
| `--color-alert-critical-ink` | `#c2410c` | the same orange at text depth |
| `--color-alert-warning-ink` | `#a16207` | the same gold at text depth |
| `--color-alert-info-ink` | `#1d4ed8` | the same sky at text depth |
| `--color-map-blurb-surface` | `oklch(0.99 0.002 260)` | a map popup's ground |
| `--color-map-blurb-soft` | `oklch(0.96 0.007 260)` | a map popup's address row and close button |
| `--color-map-blurb-edge` | `oklch(0.9 0.012 260)` | a map popup's border and footer rule |

## The contract

- **No raw color in a component.** Hex values appear in `globals.css` and in
  `rgba()` shadow stops; nowhere else. A component needing a color that no
  token names needs a new token, not a literal.
- **One hue carries the app.** Blue at four depths, with neutrals. A second
  hue is a palette decision, not a component decision. The four
  `--color-alert-*` severities in the alerts feed are the one standing
  exception, and five hues is the ceiling — a sixth needs an ADR that first
  says which of these it replaces. Each of those four exists at two depths,
  a pale fill and an `-ink` that clears 4.5:1 on `surface`; a hue and its
  ink are one color, not two, the same way `rel-tint` and `rel-deep` are.
  The inks match `SEVERITY_PIN` in `_components/incident-map-model.ts`, so a
  severity is the same color on the map and in the feed.
  A screen that needs to separate categories
  reaches for depth within the brand blue before it reaches for a hue; the
  contacts list does exactly that, and ADR-0019 records the hue-per-
  relationship version that was tried and dropped.
- **A token pair is used together.** Each `-deep` is the text, ring and
  initials color for its own `-tint` and for no other ground; the pairs were
  chosen so a 10px uppercase badge clears 4.5:1, and a `deep` on a different
  fill is unmeasured.
- **Relationship is not carried by color.** Every contact row shares
  `--color-rel-tint` and `--color-rel-deep`, whatever the relationship and
  whether or not one is saved; the badge's wording is what separates a sibling
  from a friend. A relationship added to the enum needs no palette work at
  all. Two versions that did encode it — a hue per value, then two depths —
  were tried and dropped; ADR-0019 has both.
- **No row is greyed.** Every contact on this list is someone who gets called,
  so none of them is a disabled or secondary state. A contact saved without a
  relationship takes the same blue as the rest and simply has no pill — a
  neutral avatar beside blue ones read as a row that had failed to load.
- **A tint is measured against the row it sits on, not only against its own
  text.** `surface` is `#fff`, so a fill above about 88% lightness clears
  4.5:1 with its `deep` and is still invisible as a badge — `rel-tint` is
  1.23:1 against the row. A fill that pale is allowed only with a 1px
  `deep`/25 edge, and then the edge is what makes it a badge; without one it
  is a word floating on the row. Every relationship step is checked both
  ways: against its `deep` for the wording, and against `#fff` for the
  badge's own edge.
- **A list of records is one surface with dividers, not a stack of cards.**
  The panel is the card. A card per row means a card inside a card, which
  needs gaps to stop the two radii colliding and spends vertical space on
  separation the dividers give for free. Rows are flush, separated by
  `divide-y divide-border`, and the list carries the single radius and border.
  A row cannot use a `ring` for state, because the list clips its children —
  state is a background tint.
- **Color is never the only carrier.** The badge spells the relationship out,
  and the avatar repeats the badge's group rather than hashing the name, so a
  reader who cannot separate two depths of blue loses nothing and a reader who
  can gets a shortcut. The same holds in the feed: the severity word is
  printed beside its dot, and a chip names the alert's type in words.
- **Red belongs to SOS.** The emergency button, the dial's title, and its
  Cancel. Nothing else is red — a failing metric or a destructive secondary
  action uses `muted` plus a glyph, so red never stops meaning emergency. The
  feed's `--color-alert-emergency` and its ink are rose rather than the SOS red, and
  it marks the severity of an alert the SOS path produced; it never appears on
  a control. The SOS button's face is a radial gradient through `sos-hot` →
  `danger` → `sos-shade`, lit from above, and it carries a crimson ambient
  glow — the one shadow in the app that emits its own hue rather than taking
  the surface's.
- **Blue means interactive.** A saturated blue element does something. An
  identity mark or a label is tinted, outlined, or neutral, so a row never has
  two equally loud elements of which only one is tappable. Where a row is all
  tints — the contacts list, whose avatar, badge and call button are one pale
  blue — the control keeps a 1px `accent` edge and fills in on hover, so the
  row still has exactly one element that reads as pressable.
- **The nav is opaque, and a gradient rather than a flat fill**, as a dock
  or as a rail.
  `accent-deep` down to `nav-deep`, with a 1px white inset shadow for the top
  edge highlight. The highlight is an inset shadow rather than a `border-t` so
  it follows the full rounded edge. The dock stays opaque: it is the one
  surface that must be legible over any page, including the map.
- **The dock floats; the rail does not.** On a phone the dock is a rounded
  bar inset from three edges, because the page scrolls under it. From 768px
  the rail is square and flush to the window: it is the window's left edge,
  not an element on the page, and a screen that fills its space meets it
  without a seam of white between them.
- **The active tab is a backing, not a glow.** The current tab gets
  `bg-white/15` behind icon and label. Every tab carries the same padding, so
  moving between tabs changes color and nothing else. A `drop-shadow` glow was
  the previous treatment and blurred on high-DPI screens.
- **Nesting radii step inward.** Panel `rounded-3xl`, rows `rounded-2xl`,
  fields `rounded-lg`, pills `rounded-full`. An inner radius is never larger
  than its container's. A relationship badge is the exception at
  `rounded-lg`: it is a label, not a control, and a full round at that size
  reads as a button you can press.
- **Shadows carry the hue of the surface they fall on** — blue-cast on the
  blue-tinted panel, navy on the nav. A neutral gray shadow reads as dirt on a
  tinted ground.
- **The page ground is flat white, and the surfaces carry the structure.**
  `--color-bg` is `#ffffff` and `<body>` paints no gradient. The tinted
  gradient the shell used to carry made every white card above it a second
  rectangle to explain, and it fought the map, which is the home screen and
  has a ground of its own. With the tint gone, a block is told apart from the
  page by its hairline `border` and its radius, not by sitting on a different
  color. A screen that wants to group things reaches for a bordered
  `surface` card, not a tint behind it.
- **A shadow on the white ground is navy-cast, not gray.** The same rule as
  below: shadows take the hue of what they fall on, and the app's neutral is
  the body navy, so a card's shadow is `rgba(15,23,42,…)` at a low alpha. A
  literal gray still reads as dirt, white ground or not.
- **Glass needs something behind it.** `backdrop-blur` on a flat background
  renders as a washed-out rectangle. A translucent surface either sits over
  scrolling content or over a painted wash; otherwise it is opaque.
- **Translucency does not stack.** One glass layer per view. A translucent row
  inside a translucent panel costs a second compositor pass for an effect
  nobody can see, and every layer desaturates what sits on it — the contacts
  list's relationship hues read as washed out until its rows went opaque. The
  panel is the glass; what sits in the panel is `surface`.
- **A sheet of fields inverts the figure and the ground.** A sheet is `panel`
  by default and what sits on it is `surface`, which is the rule above. A sheet
  that is mostly inputs takes `tone="surface"` instead, and its fields carry
  the tint: `bg-tint/35` behind a `border-border` hairline, deepening to
  `bg-tint/50` on focus. The reason is that `tint` is `#e2e8ff` and `panel` is
  `#e9edff`, so a tinted field on a `panel` sheet has almost no edge against
  its own ground, and a `surface` field there is lighter than the sheet, which
  reads as a label rather than something to type into. The choice is a prop on
  the sheet rather than a background override at the call site, so a sheet
  picks one of two surfaces and cannot invent a third.

## The page shell

The shell has two layouts, switched at Tailwind's `md` breakpoint (768px).
The incident feed adds a wider arrangement at `lg` (1024px).

| Width | Nav | Content |
|---|---|---|
| Under 768px (phone) | A dock along the bottom, centered, at most 369px wide | One column, `max-w-phone` (393px), centered, 16px gutters, 96px of clearance above the dock |
| 768px and up (tablet, desktop) | A rail down the left edge, 160px wide, full height, flush to the window on three sides and square-cornered. Each tab is a row — icon, then label — and SOS sits at the foot under an "Emergency help" caption, 80px across where the dock's is 60px. When the viewport is too short to fit them all, the rail scrolls rather than pushing SOS off-screen | Starts 32px right of the rail, with a 32px right gutter. Each screen states its own width and centers in the space beside the rail |
| 1024px and up | The same rail | Incident feed: cards in two columns. Contacts: a workspace that fills the space beside the rail |

- **Every page has one `<main>`**, the signed-in map included: its frame is
  `position: fixed`, so the landmark is a bare `<main>` that adds no box.
- **One nav, two placements.** The dock and the rail are the same
  `<nav aria-label="Primary">`, with the same links in the same order:
  Home, Feed, Alerts, Contacts, SOS. Only CSS moves it, so Tab order is
  the same at every width. On the phone, SOS sits visually in the middle of
  the dock but is reached last by Tab. That predates this layout and is not
  repeated on the rail, where SOS is last both on screen and in Tab order.
- **The rail carries two things the dock does not: the brand mark and sign-out.**
    At the top of the rail (768px and up), above the tabs, sits the 32px
    SafeWatch logo (`/logo.svg`) paired with the wordmark inside a link to `/`
    whose accessible name is `"SafeWatch home"`. The phone dock has no logo.
    At the foot of the rail, below SOS, sits sign-out under a hairline. The dock is a five-column grid with SOS
  in the middle and no sixth slot, so a phone signs out from the contacts
  screen instead. Sign-out is a server action, so the layout renders the
  control and the nav, a client component, is only given somewhere to put
  it.
- **The shell does not cap the content; each screen does.** Reading screens
  cap at `max-w-3xl` (768px) from 768px up: alerts and incident detail. A row
  of text stretched to 1152px is too long to read. The incident feed caps at
  `max-w-6xl`, home at `max-w-lg`, signup at `max-w-md`.
- **Contacts is a workspace from 1024px**, not a reading column: the circle
  and the people sit side by side, and the screen takes the whole space
  beside the rail, its panel meeting the window on three sides.
  [ADR-0023](../adr/0023-the-desktop-shell.md) records why the cap moved
  out of the shell, why the rail is flush, and what both cost.
- **Home is the full-bleed map.** Under 768px its frame is the phone
  column. From 768px it fills the viewport to the right of the rail (160px
  from the left edge, the rail's own width, so nothing on the map sits
  under it), and the facilities coachmark uses the same frame.
- **Bottom sheets** pin to the bottom edge on phones. From 768px they open
  as a dialog centered in the viewport, `max-w-lg`, with all corners
  rounded.
- **No horizontal scrolling from 360px up, on any screen.** A fixed-width
  element wider than 328px (360px minus the gutters) is a defect.
- **Screen titles carry the decorative brand mark.** Incident Feed, Alerts
    Feed, and Safety Circle (both "Safety Circle" and the "New Contact" sheet
    title) place `/logo.svg` at 28 × 28px (`size-7`, `rounded-lg`, `gap-2.5`)
    in front of the heading text, inline and vertically centered so every title
    still fits on one line at 390px without clipping. The image is decorative
    (`alt=""` and `aria-hidden="true"`) so screen readers announce each title
    unchanged. The browser tab uses the square mark at `apps/web/app/icon.svg`,
    which Next serves at `/icon.svg`; no copy lives in `public/`, where one
    conflicts with it and the icon returns 500.
    - **Every screen names itself in its title**, as `<Screen> · SafeWatch`:
  `Map`, `Incident feed`, `Incident details`, `Alerts`, `Contacts` and
  `Complete your profile`. The signed-out landing page is plain
  `SafeWatch`. Screen readers announce the title on each navigation, so a
  title shared by every screen tells the user nothing about where they
  landed.
- **Breakpoints are Tailwind's defaults** (`md`, `lg`). There are no custom
  breakpoint tokens; `--container-phone` is the one width token.

## Interaction standards

- **Every interactive element has a visible `focus-visible` style**, as an
  `outline` with `outline-offset-2` — never `ring`, which collides with the
  `box-shadow` stack used for glass and glow. `outline-white` on dark
  surfaces, `outline-accent` on light. A field's border colour change is not
  a focus style, and `outline-none` never appears without the outline that
  replaces it. A composite field (the address bar: an input inside a pill)
  draws the outline on the pill with `has-[input:focus-visible]:`.
- **`focus-visible`, not `focus`** — a mouse click must not light up a ring.
- **Motion respects `prefers-reduced-motion: reduce`**, which collapses every
  animation and transition to `0.01ms`, and every animation delay to `0s`, in
  `globals.css`. The spring entrances are the reason this exists; the delay
  matters because a staggered entrance with `backwards` fill stays invisible
  for its whole delay. Motion the CSS can't reach (the map's zooms, flights
  and fits) checks the setting itself and jumps instead.
- **Decorative imagery is `aria-hidden`**, including every `Icon`. A control
  whose only content is an icon carries an `aria-label` saying what it does,
  not what it looks like.
- **A control's accessible name states its effect.** A button opening a
  chooser is labelled for the chooser, with `aria-haspopup="dialog"` — not for
  the action the chooser might lead to.
- **A control that is busy is `aria-disabled`, not `disabled`.** A
  `disabled` button drops the keyboard focus it holds, back to the top of the
  page. A busy control keeps focus, ignores the press in its handler, and is
  styled with `aria-disabled:`. `disabled` stays for a control that can't act
  yet and was never pressed (Save with a required field empty).
- **A control that removes itself hands focus on.** When a press unmounts
  the button (Try again, Keep, closing a key, the last "Show more"), focus
  moves to the thing that replaced it: the card that now says "Loading", the
  button that brings the control back, the first new row. Focus is never left
  on `<body>`.
- **Status text goes in a live region that is on the page before the text.**
  A `role="status"` element that mounts already holding its words, or sits
  inside `empty:hidden`, is often not read. The region is rendered from the
  first paint and filled later; where a list swaps in wholesale, `Announce`
  (`app/_components/announce.tsx`) mounts empty and fills after mount. A
  filter that changes what is shown says how many results it left.
- **A control's accessible name contains its visible text**, words in the
  same order (WCAG 2.5.3), so a voice-control user can say what they see. An
  `aria-label` may add to the visible words ("Alert contacts. Sends your
  emergency contacts an SOS"), never replace them. A label that swaps with
  state ("Edit circle" / "Done") carries the state itself and takes no
  `aria-pressed`.
- **State survives forced colours (Windows High Contrast).** Forced colours
  repaint fills and drop shadows, rings and gradients. A global rule in
  `globals.css` paints every `aria-pressed="true"`, `aria-current` and checked
  switch in the system `Highlight`, so a selected chip, the current tab or
  an "on" switch still reads as selected. A control whose only edge is a ring
  or a fill carries a transparent border, which forced colours draw (or a
  `forced-colors:border-2` that exists only there, as on sign-in and SOS);
  `Icon` opts out with `forced-color-adjust: preserve-parent-color`, so its
  mask is painted in its parent's forced text colour rather than repainted
  away or left in the author's colour.
- **Every page has one `<h1>`, then `<h2>`s.** The map's popups, facility
  key and status card are `<h2>`s under the page's hidden "Active incidents
  map". A missing page renders the app's own `not-found.tsx` ("Page not
  found · SafeWatch"), not Next's default.
- **Press areas are at least 44 × 44px.** `size-11` / `min-h-11` on the
  control, or an invisible `after:` margin around a smaller visual (the
  phone's Edit pill, the map popup's close disc) where the design wants the
  mark lighter than its target.
- **Modals are native `<dialog>` opened with `showModal()`.** Focus trapping,
  Escape to close, inertness of the page behind, and the `::backdrop` all come
  from the element. A hand-rolled overlay has to reimplement four behaviours
  correctly and typically reimplements one, so replacing a `<dialog>` with a
  positioned `div` is a regression even when it looks identical.

## Boundaries

- **No dark mode.** Tokens are defined once under `@theme inline`. Adding dark
  mode means raw values on `:root` plus a `prefers-color-scheme` override,
  with the theme block pointing at them through `var()` — `inline` exists for
  exactly that indirection, and the structure is already in place.
- **Two icon sources, and which to reach for.** The app's own `Icon` masks a
  24px white PNG from `/public/icons/` so the glyph takes `currentColor`; it
  is raster, so it softens on high-density screens. `lucide-react` provides
  inline SVG for marks the PNG set does not have — the arrows, clock,
  crosshair and map pins on the incident screens. The incident category
  glyphs are a third case: their artwork is held as node data in
  `incident-map-model.ts`, because a map pin is a markup string for Leaflet's
  `divIcon` and no React icon component can become one without shipping
  `react-dom/server` to the browser. **No component imports
  `react-dom/server`**; that is the one firm part of this boundary.
  Replacing the PNG set with vectors throughout is a pending improvement, not
  a contract; until then a screen uses one source or the other rather than
  both for the same idea. Which icon system the app standardizes on is a
  direction worth an ADR, and does not have one yet.
- **One accepted exception to the 44px rule: map pins.** A pin's hit area
  is its 28px circle ([incident-pin](incidents/incident-pin.md)). The
  contact rows' call buttons are 44px and the old Add/Contacts tab pills are
  gone. Any other control found under 44px is a defect against the rule
  above.
- **Tab-like controls use `aria-pressed`, not the tablist pattern.** The
  Add/Contacts switch is a pair of toggle buttons; it does not expose
  `role="tablist"`/`"tab"`/`"tabpanel"`, so the panel is not programmatically
  associated with its control and arrow keys do not move between them. This is
  a known deviation, acceptable for a two-item switch and not a pattern to
  copy into a wider set.

## Verify

- `pnpm build` passes, and `grep -rE '\[#[0-9a-fA-F]{3,8}\]' apps/web/app
  apps/web/components` returns nothing — no component carries a raw hex.
  **This check currently fails**, in the Feed tab only:
  `incident_feed/incident-card.tsx`, `incident_feed/incident-feed-list.tsx`,
  `incident_feed/incident-feed-cards.tsx`,
  `incident_feed/categories/CategoryButton.tsx`,
  `incident_feed/feed-refresh.tsx` and `incident_feed/page.tsx` carry raw hex
  for severity fills, chip colors and card shadows, including hues outside
  the palette ceiling above. In the files the feed renders, the debt is the
  raw hex, not the contrast: their text colours clear the 4.5:1 rule below
  against their own fills. `incident-card.tsx` is imported by nothing and
  is not held to that: its `#8E8E93` meta text is 3.3:1 on white. It is a known debt, not a licence: a new
  component still takes tokens, and the Feed tab's own restyle is what owes
  this cleanup. Everything else in `apps/web/app`, the incident detail view,
  the map popups and the community-report label included, passes.
- **Keyboard pass.** Tab through `/contacts` from the top: title, tabs, Edit,
  every row, every call button, Log out, the nav, SOS. Every stop shows a visible
  outline. A stop that shows nothing is the defect this drill exists to catch.
- **Width pass.** In the browser's responsive mode at 360px, 768px and
  1280px wide, open home, incident feed, an incident's detail, alerts,
  contacts and sign-up. None scrolls sideways, and no control is clipped.
  At 1280px the nav is a rail and the home map fills the space beside it.
  Repeat on a real phone.
- **Desktop keyboard pass.** At 1280px, Tab from the top of home: the
  map's skip link, pins and controls, the location bar, then the
  rail's tabs and SOS. Every stop shows an outline. The nav comes after the
  page content in Tab order at every width; Shift+Tab from the top reaches it
  first.
- **Title pass.** Visit each screen and read the browser tab: it names
  that screen, followed by `· SafeWatch`. With VoiceOver or TalkBack on,
  moving between tabs in the nav announces the new screen's name.
- **Reduced-motion pass.** Turn on Reduce Motion in the OS, open the SOS dial
  and the edit sheet. Neither animates, and every SOS tile is visible the
  moment the dial opens. On the map, the zoom buttons and "Center the map on
  my location" jump without a glide.
- **Contrast.** Body and supporting text clear 4.5:1 against the surface
  behind them; text over 24px clears 3:1.

## Key ADRs

- [ADR-0019](../adr/0019-relationship-color-on-contacts.md) — relationship is
  not carried by color on the contacts list, the two versions that encoded it
  and why each was dropped, and why a tint is measured against its ground as
  well as against its text.

The single-hue palette itself and the red-means-SOS rule are still undecided
in writing and would benefit from an ADR each.
