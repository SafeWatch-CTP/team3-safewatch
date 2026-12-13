# ADR-0023: The desktop shell — a full-height rail, and screens that state their own width

## Status

Proposed

## Context

### The width

The shell capped every screen at `max-w-6xl` (1152px) in one wrapper inside
`<body>`, and `docs/specs/design-system.md` ("The page shell") stated that
cap. Reading screens narrowed themselves further: alerts and incident detail
to `max-w-3xl`, because a line of text stretched to 1152px is too long to
read. Contacts was listed with them.

Contacts stopped being a column of text. It now shows a circle diagram of the
people you would call, beside the list of them: two things to be looked at
together, neither of them a paragraph. On a laptop the 768px column left most
of the window empty, and the empty space read as a page that had failed to
load rather than as margin.

A cap in the shell cannot be opted out of from inside it. A child wider than
its centered parent does not re-center; it keeps the parent's left edge and
overflows to the right, off the window. Working around it from the page took
a `100vw` width, which is the viewport including the scrollbar and so was
wrong by the scrollbar's width on every platform that reserves one.

### The rail

From 768px the nav was a 96px rail inset 12px from the top, bottom and left:
the phone's floating dock, stood on its end. At phone size that float is
right — the page scrolls under the dock, and the gap says so. On a laptop
nothing scrolls under it, the icons sat in a narrow strip with their labels
wrapped beneath them, and the strip of white outside it belonged to nothing.

## Decision

The rail is the window's left edge from 768px: 160px wide, full height,
flush, square-cornered, each tab a row of icon then label, and SOS at the
foot under an "Emergency help" caption, 80px across where the dock's is
60px. The phone dock is untouched — it keeps its float, its inset and its
five-column grid, and only CSS tells the two apart.

The shell stops capping. `<body>` keeps the gutters and the nav clearance,
and each screen states the width it reads at:

- Alerts and incident detail: `max-w-3xl`, unchanged.
- Incident feed: `max-w-6xl`, the cap it already had, now written where it is
  used rather than inherited.
- Home and signup: their own `max-w-lg` and `max-w-md`, unchanged.
- Contacts from `lg` (1024px): no cap. It takes the whole space beside the
  rail, and negative margins give back the shell's vertical padding and right
  gutter so its panel meets the window on three sides. The panel is the
  screen's ground, not a card floating on one.

The 36px between the rail and the content stays. That gap is the rail's
breathing room, not a margin to reclaim.

## Consequences

- **Easier**: a screen's width is readable where the screen is written. No
  page has to fight a parent to be wider than the default.
- **Easier**: contacts can hold two columns at laptop width without a
  viewport-unit trick, so no horizontal scrollbar and no per-platform
  difference.
- **Harder**: nothing stops a new screen from stretching a paragraph to
  1400px. The cap used to catch that. The design system now has to, in
  review — `docs/specs/design-system.md` names the width each screen takes.
- **Accepted tradeoff**: contacts' bleed is tied to the shell's padding by
  three negative margins (`-mt-10`, `-mr-8`, `-mb-10`). Change the padding in
  `layout.tsx` and those three go stale. Both places say so.
- **Accepted tradeoff**: the contacts panel has square corners and no side
  borders from `lg` up, which is a second appearance for one surface.
- **Accepted tradeoff**: the rail takes 64px more width than before, which
  every screen beside it gives up. At 1024px that is real; the rail earns it
  by making each tab a readable row instead of a wrapped label.
- **Unverified**: how the full-height rail reads on a short laptop window in
  landscape, where it scrolls.

## See also

- `docs/specs/design-system.md`: "The page shell" — the table of what each
  width gets, and the nav placements it is shared with.
- `docs/specs/contact-management.md`: the two-column arrangement this width
  is for.
- [ADR-0019](0019-relationship-color-on-contacts.md): the other decision
  about how this screen looks, untouched by this one.
