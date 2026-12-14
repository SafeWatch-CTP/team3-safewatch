---
type: feature
---
# Emergency contacts

## Why
Users need a personal emergency-contact list so a panic flow can notify trusted people quickly and consistently.

## Where it lives
- `apps/web/app/api/v1/contacts/route.ts` — list and create
- `apps/web/app/api/v1/contacts/validation-field.ts` — which body field a `400` names ([ADR-0024](../adr/0024-validation-errors-may-name-the-field.md))
- `apps/web/app/api/v1/contacts/[id]/route.ts` — update and delete one contact
- `packages/domain/src/queries/contacts.ts`
- `packages/domain/src/zod_schemas/contacts.ts`
- `packages/db/prisma/schema/emergencyContact.prisma`
- `apps/web/app/contacts/contacts-toggle.tsx` — the screen's shell, its one sheet, and edit mode
- `apps/web/app/contacts/contacts-header.tsx` — the title and the Edit toggle
- `apps/web/app/contacts/contacts-list.tsx` — the people card: its heading, the rows, its footer line
- `apps/web/app/contacts/contacts-orbit.tsx` — the circle card, which also holds whatever action the screen puts in it
- `apps/web/app/contacts/orbit-seats.ts` — where each person sits on the ring
- `apps/web/app/contacts/contact-display.ts` — how a saved value is read out: the phone mask and the relationship's wording

## Behavior
- The server derives the acting user from the Auth.js session. No endpoint accepts a user id from the client; every query is scoped to the current user.
- `GET /api/v1/contacts` returns `200` with the current user's contacts (`id`, `firstName`, `lastName`, `phoneNumber`, `email`, `relationship`, `isPrimary`), primary first, then by last name. A user with no contacts gets `[]`.
- `POST /api/v1/contacts` creates one emergency contact for the current user and returns `201` with it.
  - The payload is validated with `createEmergencyContactSchema` before creation.
  - Required fields are `firstName`, `lastName`, `phoneNumber`; `email`, `relationship`, and `isPrimary` are optional (`isPrimary` defaults to `false`).
  - When `isPrimary` is true, any existing primary contact for that user is reset to `false` in the same transaction before the new record is created.
- `PUT /api/v1/contacts/:id` replaces all fields of one of the current user's contacts, validated with `UpdateContactSchema`, and returns `200` with the updated contact.
- `DELETE /api/v1/contacts/:id` removes one of the current user's contacts and returns `204` with no body. The row is deleted outright: `EmergencyContact` has no `deletedAt`, so there is no soft-delete path.
- A row shows the contact's name, their phone number with everything but the last four digits masked, the relationship as a badge when one is saved, and a call button. The mask is display only: the call button dials the number as saved, and a screen reader is told "Phone number ending in 4759" rather than the mask's punctuation.
- The rows sit in a card headed "Your people" with the number of them beside it, and a footer line reading "Keep your circle up to date, just in case." The card is introduced by a "Quick call" eyebrow above it, which carries the only icon on that line.
- The contacts screen reaches delete from the edit sheet, behind a two-step confirm that names the contact and states that they stop being notified on SOS. Deleting refreshes the list and closes the sheet. The control is `muted`, never red, because red belongs to SOS.
- Beside the list, in a card of its own, the screen draws the user at the center of a ring with their first three contacts around it, each as initials, first name, and relationship when one is saved. One contact sits at twelve o'clock; two or three are spaced evenly from there, all the same distance out.
- At the center is the user: a rounded blue square holding a shield, with a thin spoke running out to each person. It is the only filled shape on the ring; everybody else is initials on pale blue.
- The ring is presentational. Nothing on it calls, edits, or deletes anybody: the rows below it own every action. It is hidden from screen readers, which would otherwise read the first three people twice; the line under it still gives the count.
- A user with more than three contacts sees the first three on the ring, in the order `GET` returns them. The ring does not count the rest: the list underneath holds everybody. A user with no contacts sees no ring at all, and the list's own empty message instead.
- The ring is hidden in edit mode, because edit mode is for working through rows and the ring would push them off a phone screen.
- Under the ring, in the same card, a "Grow your circle" button opens the add form in a bottom sheet. It is hidden in edit mode for the same reason the ring is. A user with no contacts has no circle card, so the button stands on its own there — it is the only way to add the first contact.
- A phone stacks the two cards in one scrolling column, the circle then the people. From laptop width they sit side by side, the circle to the left and the people to the right, both starting at the top of the panel: the circle card fills the height, and the people card stops after its footer, its rows scrolling inside it when there are more than fit. In edit mode, where there is no circle card, the people take the full width.
- In a window under 30rem (480px) tall, such as a phone held sideways or a laptop at 400% zoom, the header no longer holds still: the panel grows to fit its content and the whole page scrolls, so the header can never leave the list, the add button and Log out with no room.
- The "Log out" button sits at the foot of the people, below their card. Sign-out itself is specified in [github-oauth](auth/github-oauth.md); this screen only places the control.
- Adding and editing both happen in that one sheet, never on a second screen or tab. Saving or deleting closes it, refreshes the list, and leaves edit mode. Focus then lands on the Edit control, since the row that opened the sheet is replaced or gone, and a status line says "Contact added", "Contact saved" or "Contact removed".
- The form says what its asterisk means ("* Required"); each required field carries `aria-required`, and the mark itself is hidden from screen readers. A server error is announced and attached to every field it might concern: the error shape carries no field name.
- While a save or delete is in flight its buttons stay focusable and ignore presses (`aria-disabled`), so the keyboard focus is never dropped. "Remove this contact" moves focus to "Keep" when the question appears; "Keep", or a failed delete, moves it back to "Remove this contact" if the question still had it. A user who tabbed on while a slow delete failed keeps their place.
- The screen is headed "Your trusted people", with a shield, above a rule that a phone does not show, then the title "Safety Circle" with its period in blue, then a line saying what the list is for. The Edit control reads "Edit circle" and swaps to "Done", and that visible text is its whole accessible name. On a phone the pill is 36px tall inside a 44px press area. The title never changes: the sheet carries its own, "New Contact" or "Edit Contact", so the page's does not change underneath it.
- A contact id that does not exist or belongs to another user returns `404` for both `PUT` and `DELETE`, never `403`.
- Validation failures return `400`. Unknown or invalid auth state returns `401`. Anything unexpected returns `500`.
- Every error has the shape `{ error: { code, message } }`; raw Prisma errors and stack traces never reach the client. A `400` from `POST` or `PUT` also names the body field its message is about (`field`, e.g. `"phoneNumber"`) when the failure concerns one field ([ADR-0024](../adr/0024-validation-errors-may-name-the-field.md)).
- The form marks only that field invalid (`aria-invalid`), ties the message to it alone (`aria-describedby`), and moves focus to it, so a screen reader reads the field and the message together. Without a `field` (a network failure, an unexpected error) the message shows above the form and no field is marked.

## Examples

| State / input | Behavior |
|---|---|
| `POST` valid payload with `isPrimary: true` | Creates a contact and marks it as the user's primary contact |
| `POST` with an existing primary contact | Old primary is cleared and the new record is created |
| `POST` missing `firstName` or invalid email | Returns 400 and no record is created |
| `POST` with phone `"12345"` | 400 with `field: "phoneNumber"` and "Enter a 10-digit US phone number."; the form marks the phone field invalid and focuses it |
| `GET` for a user with no contacts | Returns 200 with `[]` |
| `GET` for user A | Returns only A's contacts, never another user's |
| `PUT` with a valid body for own contact | Returns 200 with the updated contact |
| `PUT` or `DELETE` with another user's contact id | Returns 404 and nothing changes |
| `DELETE` own contact | Returns 204; the contact no longer appears in `GET` |
| Delete confirmed in the edit sheet | The contact is removed, the list refreshes, and the sheet closes |
| Delete dismissed with "Keep" | Nothing is sent and the contact is unchanged |
| One contact saved | The ring shows one person, directly above the center |
| Three contacts saved | Three people, evenly spaced, none sharing a spot |
| Five contacts saved | Three on the ring; all five in the list below it |
| No contacts saved | No circle card; the people card shows "No Contacts yet" and the button stands alone |
| A contact whose number is `914-213-4759` | The row reads `•••• 4759`, and the call button still dials the whole number |
| A number with fewer than four digits | The row reads `••••` and no digit is shown |
| A contact saved with no relationship | No badge on the row, and no second line under their name on the ring |
| Edit pressed | The ring and the "Grow your circle" button are hidden until edit mode is left |
| "Grow your circle" pressed | The sheet opens on an empty form titled "New Contact" |
| Window narrower than a laptop | One column: the circle card, then the people card, scrolling together |
| Window 320×256 (400% zoom), three contacts | The page scrolls from the header down through the circle, every row, "Grow your circle" and Log out; nothing is cut to zero height |
| Window at laptop width or wider | Two columns, both starting at the top: circle on the left, people on the right |
| A contact saved from the sheet | The sheet closes, the list refreshes, and edit mode is off |
| No authenticated user | Returns 401 |

## Verify
- Run `pnpm vitest run tests/integration/contact-create.test.ts tests/unit/orbit-seats.test.ts tests/unit/contact-display.test.ts`.
- Manual check with `pnpm dev` running: sign in with GitHub, then create/list contacts in that browser session. Confirm that signed-out API requests return `401`, and that another user's contact id returns `404` when used for `DELETE`.
- Ring drill: with three contacts, open `/contacts` and confirm each person appears once around the center, that no circle is clipped at the top of the panel, and that the person at twelve o'clock does not overlap the "You" marker. Press Edit and confirm the ring disappears, then leave edit mode and confirm it returns. Add a fourth contact and confirm the ring still shows three.
- Short-window drill: open `/contacts` with three or more contacts at 400% zoom on a 1280×1024 screen (or a 320×256 window), then on a phone held sideways. Scroll to the bottom and confirm every row, "Grow your circle" and Log out can be reached.
- Width drill: open `/contacts` on a laptop and confirm the two cards sit side by side with their tops level, that the panel meets the window on three sides with no white around it, that the rows scroll inside the people card with the circle staying put, and that pressing Edit gives the people the full width. Narrow the window past 1024px and confirm the single stacked column comes back, then past 768px and confirm the phone's panel.
- Mask drill: with a contact saved, confirm the row shows only the last four digits, that pressing the call button still offers the whole number, and that nothing in the page source beside the `tel:` link carries the other digits.
- Add drill: press "Grow your circle", confirm the sheet opens titled "New Contact" with empty fields, save a contact, and confirm the sheet closes with the new row in the list. Press it again and confirm the fields are empty rather than holding the last contact's values.
- Delete drill: with at least two contacts, press Edit, tap a contact, press "Remove this contact", then "Keep" — the contact is still there and no request was sent. Repeat and press "Remove contact" — the sheet closes and the row is gone without a page reload.

## Constraints & decisions
- Contact ownership is enforced by filtering every query on both the contact id and the current user id; update and delete use `updateMany`/`deleteMany` so a foreign or missing id affects zero rows and maps to `404`.
- `EmergencyContact` has no unique fields, so adding the same person twice creates two rows; there is no `409` conflict case.
- `PUT` replaces the whole contact. It does not yet clear other primary contacts when `isPrimary` is true, so it can leave a user with more than one primary contact.
- The ring seats at most three people because a fourth crowds it at phone width. The cap and the radius are `ORBIT_SEATS` and `ORBIT_RADIUS` in `orbit-seats.ts`, and the ring's own size is set in the component next to them.
- Four clearances hang off that radius: the box has to be wide enough to hold the people at the sides and tall enough that the scrolling panel does not clip the one at twelve o'clock, and neither that person's label nor the faces at the sides may land on the "You" marker. `orbit-seats.ts` states all four and `tests/unit/orbit-seats.test.ts` asserts them; changing the radius alone reintroduces one.
- On a phone the contacts panel fills the viewport, square to the edges, with the nav dock over its lower padding. From `md` it goes back to the inset rounded card, because the nav is a left rail there and a full-bleed panel would run under it.
- Source order is the same at every width — the circle card with its button, then the people card — and the laptop layout is a grid that places the two rather than reordering them, so a reader and the tab order do not change when the window does.
- At laptop width the panel takes the whole space beside the rail and meets the window on three sides, rather than sitting inside a centered column. The panel is this screen's ground, not a card on one. [ADR-0023](../adr/0023-the-desktop-shell.md) records the decision, including the negative margins in `page.tsx` that give back the shell's padding and go stale if that padding changes.
- The ring is drawn at one size in pixels and scaled up at laptop width rather than given a second set of radii. A second set would be a second set of clearances to keep true; scaling keeps the ones `orbit-seats.ts` states, whatever the screen.
- Seat placement lives in `orbit-seats.ts` rather than in the component, because the test setup runs in node with no DOM: geometry left inside a component can only be eyeballed, not tested.
- Every face on the ring gets the same treatment, whatever the relationship. Color separates the ring from the page, not one person from another — [ADR-0019](../adr/0019-relationship-color-on-contacts.md) records why relationship stopped carrying color in the rows, and the ring follows it.
- The ring reads the contacts the page already loaded. It issues no request of its own, so it cannot disagree with the list beneath it.
- One sheet holds both forms rather than one sheet each. `BottomSheet` gives its title a fixed id, and a closed sheet still renders its `<dialog>`, so two mounted at once would repeat that id in the document.
- The add form is keyed, so opening the sheet after a save starts from empty fields rather than from React's reuse of the previous form's state.
- Authentication and user identity follow the session contract in [auth](auth.md).

## Out of scope
- Partial updates (`PATCH`) are not supported; clients send the full contact to `PUT`.
- Bulk notification dispatch and alert-history logic are covered by the alerting feature set.
- A ranked calling order. `isPrimary` marks one contact, and nothing orders the rest; a real order is a schema change and needs its own spec.
- Masking a contact's name or email. Only the phone number is masked, and only on screen.
- A phone-number format. The number is shown as the last four digits of whatever was typed; nothing normalizes or validates its shape beyond the create schema.
