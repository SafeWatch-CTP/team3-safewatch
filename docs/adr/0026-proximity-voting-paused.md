# ADR-0026: Proximity voting is paused; the reporter closes their own report

## Status

Proposed

## Context

A community report could be answered with "still there" / "not there" by any
signed-in user. A "not there" closed the report for everyone. The answer had
to arrive with a position, and the server refused it when that position was
more than `MARK_RADIUS_MILES` from the incident
([still-there spec](../specs/incidents/still-there.md)).

The position came from the same browser that sent the answer: device
coordinates, a dragged pin, or a typed address, chosen in the client. The
distance check therefore proved that the *client* said it was nearby. It
needed no tooling to defeat — the request body is editable in devtools — and
it collected a location per vote that nothing else used. Proximity was
decoration, and it read as a guarantee.

Two smaller defects rode with it. The first "not there" closed the report for
everyone, whoever sent it, so one person could end a report about their own
block. And a reporter had no way to close their own report at all, which is
the one closure no third party's evidence can be better than.

## Decision

Proximity voting is paused. Only the authenticated reporter can close an open
community report, using "not there" from the detail page, and the request
carries no position.

- The detail page explains the pause and offers the reporter a close button;
  it asks for no location.
- Everyone else's answers on an open community report are refused with
  `403 NOT_MARKABLE`; a closed one answers `409 CONFLICT` first. Historical
  marks stay visible.
- `DELETE` withdraws only the caller's own mark and never changes the report's
  state.
- The request body is `{ answer }` alone: `MarkIncidentSchema` no longer has a
  position, so nothing new is collected and nothing new can be logged.
- An open report still ends on its own: the worker expires it two hours after
  it was filed, writing the timeline entry in the same transaction.

## Consequences

- Residents can no longer confirm a hazard for their neighbours. The report
  now carries its author's word and the clock, not the crowd's.
- The geofence, its radius constant and the `TOO_FAR` / `POSITION_REQUIRED`
  refusals are gone from `packages/domain/src/queries/incident-marks.ts` and
  from the route. Any client still sending a position has it ignored.
- Closure is now an authorization question — is the caller the author? — which
  the query answers, instead of a distance question it could not answer.
- Restoring proximity voting later means establishing position server-side
  (a trusted source, not the caller's body) and re-deciding how many voices
  close a report.

## Alternatives considered

- **Keep the distance check.** Cheapest to keep; rejected because it was
  unverifiable in principle — the caller supplied the evidence.
- **Verify the position server-side.** The app has a Photon address lookup and
  device geolocation, both caller-driven as well
  ([ADR-0016](0016-address-lookup-provider.md)). A server-observed IP is city
  granularity, which cannot separate two blocks. Nothing available narrows a
  browser's claim.
- **Threshold it: two witnesses close a report.** Still unverifiable, and one
  person with two accounts defeats it.
- **Reporter closure only, and keep the crowd's marks as context.** Leaves
  marks that never change anything and read as votes; rejected as worse than
  saying voting is paused.
- **Remove community reports altogether.** Throws away the reporting flow to
  fix the closure rule.

## See also

- [`docs/specs/incidents/still-there.md`](../specs/incidents/still-there.md) —
  the behavior this decides.
- [`docs/specs/incidents/self-report.md`](../specs/incidents/self-report.md) —
  how the report is filed and attributed.
- [`docs/specs/incidents/community-report-label.md`](../specs/incidents/community-report-label.md)
  — how the feed marks a report as a resident's.
