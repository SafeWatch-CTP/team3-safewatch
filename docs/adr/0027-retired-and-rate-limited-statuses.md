# ADR-0027: The error contract adds 410 for a retired endpoint and 429 for a rate limit

## Status

Proposed

## Context

`docs/specs/web.md` fixes the statuses a route may answer with:
400 / 401 / 403 / 404 / 409. Two feature specs have each turned down a
status because adding one is a decision for an ADR, not a route:
`sos-button.md` answers a refused SOS with 409 instead of 429, and
`voice-transcription.md` answers a rejected upload with 400 instead of 413
or 415.

Two routes now need an answer that none of the five gives:

- **`POST /api/v1/auth/register` is retired.** GitHub sign-in replaced
  password signup ([auth spec](../specs/auth.md)). 404 means "absent or
  foreign" in this contract, which would tell an old client that a resource
  was missing rather than that the endpoint is gone. 403 would suggest a
  different caller might be allowed.
- **Filing a community report has a quota.** At most five reports per
  account commit in a rolling minute
  ([self-report spec](../specs/incidents/self-report.md)). 409 would claim a
  conflict with a resource that doesn't exist, and gives the client no hint
  of when to try again.

## Decision

Two statuses join the contract, with the usual shape,
`{ error: { code, message } }`:

- **`410 GONE`**: an endpoint that no longer exists for anyone. It answers
  every caller the same way, signed in or not, so it says nothing about any
  resource and carries no 404-style existence guarantee. Today that is
  registration only.
- **`429 RATE_LIMITED`**: the caller has sent a request more often than a
  stated rate allows. It always carries `Retry-After` in seconds. Today that
  is filing a community report: the sixth in a minute gets
  `Retry-After: 60`.

A limit that is really one conflicting resource keeps answering 409. A
second SOS while one is active conflicts with that SOS; it is not a rate.

## Consequences

- A client that branches on status has two more cases, and both arrive on
  routes it already calls. Registration answered `201` on success and now
  answers `410` to everyone; filing a community report can now answer `429`.
  A client of either route must handle the new status.
- Every new 429 must say its rate in its feature spec and send
  `Retry-After`; a 429 without one is a defect.
- 413 and 415 are still not in the contract, so an oversized or mistyped
  upload is still a 400 that names the rule it broke.

## Alternatives considered

- **404 for the retired endpoint.** Reads as "this thing isn't here", which
  is true of resources, not of an endpoint nobody can use any more.
- **409 or 403 for the quota.** Neither names a rate or tells the client
  when to retry, and 403 reads as "not you" rather than "not now".
- **Deleting the register route outright.** Next.js would answer with its
  own 404 page, outside the error shape.

## See also

- [`docs/specs/web.md`](../specs/web.md): the status set this widens.
- [ADR-0024](0024-validation-errors-may-name-the-field.md): the previous
  change to the same contract.
