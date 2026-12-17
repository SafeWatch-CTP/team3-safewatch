---
type: feature
---
# GitHub sign-in and profile completion

## Why

Users can sign in with an existing GitHub account instead of creating a
separate credential, making onboarding faster while allowing SafeWatch to
prefill available profile details. Profile completion also asks each user's
date of birth once. SafeWatch collects location, phone numbers, emergency
contacts and voice notes, and it keeps no account for anyone under 13.

## Where it lives

- `packages/auth/` — GitHub OAuth configuration, session-derived identity, and
  the sign-in refusal for a browser an under-13 answer has marked.
- `packages/db/prisma/schema/` — persistent OAuth accounts and sessions, and
  `User.ageScreenedAt`.
- `packages/domain/` — profile completion validation, user-scoped updates, and
  the under-13 deletion.
- `packages/redis/` — the live location and map entries that deletion removes.
- `apps/web/app/` — landing page, `/signup`, dashboard, and auth callbacks.

## Behavior

- The landing page offers a GitHub sign-in button that starts GitHub's OAuth
  authorization flow and requests access to the user's basic profile and email.
- After authorization, the app creates a database-backed session and stores its
  token in a secure, HTTP-only cookie.
- A user with a phone number on file proceeds to the main dashboard. A new user
  or returning user without a phone number is sent to `/signup` to complete
  their profile before accessing the dashboard. A phone number is only ever
  saved together with an answer of 13 or older.
- Signed-in users can sign out from the nav rail (a "Log out" row at its
  foot, from 768px up), from the Contacts tab (a "Log out" button under the
  contact list, which is where a phone signs out, since the dock has no room
  for a sixth item), and from `/signup`. Signing out invalidates the Auth.js
  session and returns them to the landing page. The home map carries no
  sign-out control.
- `/signup` scrolls when its card is taller than the screen (a phone held
  sideways, 200% zoom, a 320px-wide viewport), and its content clears the
  bottom nav dock on phones and the rail from 768px, so "Continue to App"
  can always be reached and is never under the nav.
- The `/signup` fields keep the same fill and text colour in every state:
  in dark mode, typed text stays light on the dark field after a failed
  submit, and only the border turns red.
- `/signup` is available only to signed-in users who still need a phone number.
  The form is prefilled with the GitHub name when available and sends the
  name, phone number and date of birth through `PATCH /api/user/profile`.
- All three fields are marked required (`aria-required`, and a visible
  "* Required" line explains the mark) and carry `autocomplete` (`name`,
  `tel`, `bday`), so a browser or password manager can fill them.
- The date-of-birth question is neutral: the field starts empty, and nothing
  on `/signup`, in its errors, or in the API's responses states a minimum age.
  A date in the future or before 1 January 1900 is a `400 VALIDATION_ERROR`
  and saves nothing. Each error says what to fix: an empty field reads "Date
  of birth is required", a date the browser holds only part of reads "Enter
  the whole date: day, month and year.", and one out of range reads "Enter a
  date between 1 January 1900 and today."
- Age is counted in whole years against the server's current UTC date, and
  the thirteenth birthday counts: a user born on this date 13 years ago is 13.
- For a user who is 13 or older, one update saves the name and phone number
  and records when the question was answered (`User.ageScreenedAt`). The date
  of birth itself is used for that one comparison and is never stored or
  logged.
- A user under 13 gets `403 NOT_ELIGIBLE`, and everything SafeWatch holds for
  the account is deleted before the response is sent: the user row, its GitHub
  account link and every session (so it is signed out on every device), its
  profile, emergency contacts, push subscriptions, alert-feed rows and Still
  there / Not there answers, the SOS alerts it sent (including any whose
  contacts it has since deleted), and the community reports it filed.
- A deleted report takes with it what hangs off it, whoever wrote it: other
  users' Still there / Not there answers on it, its timeline updates, and the
  area alerts raised from it with their feed rows. Nothing else of another
  user's is touched.
- The database rows go in one transaction, which also records the Redis
  entries to remove: the account's live location and its reports' map
  entries. They are removed right after the commit. A removal Redis refuses
  stays recorded, and the worker retries it on each of its rounds until
  Redis accepts it. A Redis failure never undoes the deletion or changes the
  response.
- The same response marks the browser for 24 hours with an `HttpOnly` cookie.
  While the browser is marked, the landing page shows "SafeWatch isn't
  available to you, and the details you gave it have been deleted." in place
  of the GitHub button. A GitHub sign-in started from that browser is refused
  before any account is created. Going back to `/signup` lands on the landing
  page, because the session is gone.
- Profile completion accepts any signed-in user, so an account that already
  completed its profile and sends an under-13 date is deleted the same way,
  with everything listed above.
- Profile completion validates the name, phone number and date of birth,
  updates only the session user, and never accepts a user id from the client.
  A phone number already belonging to another account returns 409 without
  changing either account, and the form marks the phone field with "Phone
  number already registered."
- When a submit fails a field, in the form or with that 409, focus moves to
  the first failed field only after the render that marks it invalid, so a
  screen reader reads the field and its message together. A second failed
  submit moves focus again. While the request is in flight "Continue to App"
  keeps focus and ignores presses (`aria-disabled`); a server error is
  announced in an alert region that is on the page before its text.
- A matching email alone cannot link a GitHub identity. Existing links use the provider account ID.
  When GitHub's verified email already belongs to an account with no GitHub
  link, sign-in stops without a session and the landing page says the email
  is used by another SafeWatch account and that trying again won't help.
- The callback validates GitHub's OAuth issuer (`https://github.com/login/oauth`)
  before removing its `iss` parameter for the configured Auth.js OAuth handler;
  any different issuer is rejected.
- If GitHub returns `access_denied`, the app returns the user to the landing
  page and displays a clear cancellation notice. Other callback errors display
  a generic message and do not expose provider details.
- Signed-out API requests return 401 using `{ error: { code, message } }`.
  Auth callbacks and `/api/health` remain public.

## Examples

| State / input | Behavior |
|---|---|
| GitHub authorization succeeds for a registered user with a phone number | The user reaches the dashboard with an active session. |
| GitHub authorization succeeds for a new user | The user reaches `/signup` with available GitHub profile details prefilled. |
| A returning user has no phone number | The user reaches `/signup` to complete their profile. |
| A signed-out user opens `/signup` | The user is returned to the landing page. |
| A user with a phone number opens `/signup` | The user is returned to the dashboard. |
| A new user's thirteenth birthday is today | The profile is saved, `ageScreenedAt` is set, and the user reaches the dashboard; no column holds the date. |
| A new user's thirteenth birthday is tomorrow | `403 NOT_ELIGIBLE`; the user, account and session rows are gone and the browser is marked. |
| A date of birth in the future, or before 1900 | `400 VALIDATION_ERROR` reading "Enter a date between 1 January 1900 and today."; nothing is saved and nothing is deleted. |
| `/signup` submitted with the date of birth empty | The field shows "Date of birth is required" and nothing is sent. |
| `/signup` submitted with only the day and month of the date typed | The field shows "Enter the whole date: day, month and year." and nothing is sent. |
| `/signup` submitted with the name and date of birth both empty | Focus lands on the name field, already marked invalid and described by its message. |
| An account with contacts, a sent SOS, a filed report and a Still there answer sends an under-13 date | All of it is deleted, including the SOS alert. Another user's Still there on the deleted report goes with the report; that user's own contacts and SOS alerts, and alerts about incidents the account did not file, stay. |
| An account sent an SOS, deleted the contact it went to, then sends an under-13 date | The SOS alert is deleted: it records its sender, not only its recipients. |
| An under-13 answer while Redis is unreachable | The account is still deleted and the browser marked; the Redis removals stay recorded, and a worker round after Redis returns removes them. |
| A marked browser opens the landing page | The notice shows and there is no GitHub button. |
| A GitHub sign-in reaches the callback from a marked browser | Refused; no user, account or session row is created, and the landing page shows the notice. |
| A marked browser opens the landing page 24 hours later | The mark has expired and the GitHub button is back. |
| `/signup` in dark mode, submitted with an invalid phone number | The typed number stays readable, light on the dark field; the border turns red and the error shows below |
| `/signup` on a phone held sideways, or at 200% zoom | The page scrolls; the heading and "Continue to App" are both reachable and neither sits under the nav. |
| A signed-in user chooses “로그아웃” | The session ends and the user returns to the landing page. |
| Profile completion uses an existing phone number | The API returns 409 and leaves both accounts unchanged. |
| GitHub reports an unverified email matching an existing account | The app does not link the account and sign-in fails safely. |
| GitHub's verified email belongs to an account with no GitHub link | No link and no session; the landing page says the email is used by another account and that trying again won't help. |
| The user denies GitHub authorization | The landing page displays an authentication-canceled notice. |
| A submitted phone number belongs to another account | Profile completion returns a conflict and leaves both accounts unchanged. |
| A signed-out client requests a protected API | The API returns 401 with the standard error shape. |

## Verify

- Run `pnpm test`, `pnpm test:integration`, `pnpm typecheck`, and `pnpm build`.
- Verify email checks, session persistence, callback cancellation, onboarding
  routing, protected API behavior, and phone conflicts with the integration
  tests under `tests/integration/`.
- With GitHub OAuth credentials configured, approve authorization and confirm a
  session cookie is stored and the correct destination is reached.
- Deny authorization at GitHub and confirm the landing page shows a clear
  cancellation notice without exposing callback details.
- At 1280px wide, tab through the nav rail and confirm "Log out" is the last
  stop after SOS, shows a focus ring, and ends the session on Enter. Narrow to
  640px and confirm the row is gone and the Contacts tab still carries one.
- Open `/signup` in a 568×320 viewport (a small phone held sideways) and at
  200% zoom: scroll to the bottom and confirm "Continue to App" sits fully
  above the nav dock, and scroll to the top and confirm the heading is not
  cut off.
- `pnpm vitest run tests/integration/user-profile-completion.test.ts` covers
  the age question: a thirteenth birthday today passes and one tomorrow is
  refused, the 400 cases save nothing, and a passing answer sets
  `ageScreenedAt`. For the under-13 deletion it seeds an account with
  contacts, a push subscription, a sent SOS, a filed report and a Still there
  answer, answers under 13, and asserts every one of those rows is gone, that
  another user's answer on the deleted report goes with it while that user's
  own rows stay, that an SOS is deleted even after the contact it went to
  was, and that the response sets the mark, with Redis up (no removal left recorded) and with
  Redis down (every removal left recorded).
- `pnpm vitest run tests/integration/geo-cleanup.test.ts` covers the worker's
  retry: a removal Redis accepts deletes its record, and one it refuses stays,
  with its attempts counted.
- `pnpm vitest run tests/integration/github-signin.test.ts` asserts the
  `signIn` callback refuses a marked browser and allows any other. Auth.js
  runs that callback before its adapter writes, which is what keeps a refused
  sign-in from creating a row; the OAuth handshake itself needs GitHub and is
  not run in a test.
- In a browser, answer with an under-13 date: the landing page shows the
  notice and no GitHub button, Back returns to the landing page, and the
  `403` body in the network tab names no age.
- With `TELEMETRY_TO_CONSOLE=1`, complete a profile and search the console
  output for the date entered: it does not appear.

## Constraints & decisions

- GitHub is the only OAuth provider; alternative providers and
  email/password login are out of scope.
- Email collisions without an existing link require separate ownership review.
- Phone number remains required before dashboard access; OAuth does not mark a
  phone number as verified.
- The question sits on `/signup`, after GitHub sign-in, not on the landing
  page before it: every account already passes through `/signup`, and there
  the server enforces the answer. The cost is that GitHub's name, email and
  avatar are stored for the moments before an under-13 answer deletes them.
- Only the time of the answer is kept, never the date: the date has no use
  after the comparison, and a stored birth date is one more personal detail
  to leak.
- Dashboard access checks only the phone number: profile completion saves it
  together with the answer, so no account gains one without answering.
  Nothing asks an account that already has a phone number; accounts from
  before the question are removed, not asked.
- An under-13 answer deletes the account rather than suspending it, and
  deletes the reports it filed, where the schema's default would keep them
  with the reporter cleared: SafeWatch has no parental-consent flow, so it
  keeps nothing collected from a child.
- An SOS alert records its sender (`Alert.senderId`), because its delivery
  logs vanish with the contacts they went to and would leave the alert,
  coordinates included, tied to no one. The deletion matches on the sender,
  and on the logs for an alert written before the column existed.
- The Redis removals are recorded inside the database transaction, not only
  attempted after it: Redis keeps a location and report coordinates with no
  expiry, so a removal lost to an outage would keep them indefinitely. The
  worker retries them, because a retry has to outlive the request.
- The question states no minimum age and has no default, following the FTC's
  guidance for a neutral age screen, so it does not invite a false answer.
- The browser mark lasts 24 hours: long enough that going back and entering
  an earlier year does not work, short enough not to shut a parent out of a
  shared computer for long. The screen is self-declared, not verification.
- Session-derived identity is the sole source of the current user, following
  the [auth infrastructure contract](../auth.md).

## Out of scope

- Phone verification, multi-factor authentication, and alternative sign-in
  providers are not part of this feature.
- Parental consent, age verification beyond the self-declared date, and
  account deletion or export on request do not exist yet.
- Changes to the auth subsystem's broader access-control contract are covered
  by [auth](../auth.md).
