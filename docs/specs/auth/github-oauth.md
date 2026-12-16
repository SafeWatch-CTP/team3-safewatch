---
type: feature
---
# GitHub sign-in and profile completion

## Why

Users can sign in with an existing GitHub account instead of creating a
separate credential, making onboarding faster while allowing SafeWatch to
prefill available profile details.

## Where it lives

- `packages/auth/` — GitHub OAuth configuration and session-derived identity.
- `packages/db/prisma/schema/` — persistent OAuth accounts and sessions.
- `packages/domain/` — profile completion validation and user-scoped updates.
- `apps/web/app/` — landing page, `/signup`, dashboard, and auth callbacks.

## Behavior

- The landing page offers a GitHub sign-in button that starts GitHub's OAuth
  authorization flow and requests access to the user's basic profile and email.
- After authorization, the app creates a database-backed session and stores its
  token in a secure, HTTP-only cookie.
- A user with a phone number on file proceeds to the main dashboard. A new user
  or returning user without a phone number is sent to `/signup` to complete
  their profile before accessing the dashboard.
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
  The form is prefilled with the GitHub name when available and updates the
  session user's name and phone through `PATCH /api/user/profile`.
- Both fields are marked required (`aria-required`, and a visible "* Required"
  line explains the mark) and carry `autocomplete` (`name`, `tel`), so a
  browser or password manager can fill them.
- Profile completion validates the name and phone number, updates only the
  session user, and never accepts a user id from the client. A phone number
  already belonging to another account returns 409 without changing either
  account. The form then marks the phone field with "Phone number already
  registered." and moves focus to it, so a screen reader reads the field and
  the message together. While the request is in flight "Continue to App"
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

## Constraints & decisions

- GitHub is the only OAuth provider; alternative providers and
  email/password login are out of scope.
- Email collisions without an existing link require separate ownership review.
- Phone number remains required before dashboard access; OAuth does not mark a
  phone number as verified.
- Session-derived identity is the sole source of the current user, following
  the [auth infrastructure contract](../auth.md).

## Out of scope

- Phone verification, multi-factor authentication, and alternative sign-in
  providers are not part of this feature.
- Changes to the auth subsystem's broader access-control contract are covered
  by [auth](../auth.md).
