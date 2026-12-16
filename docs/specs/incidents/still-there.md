---
type: feature
---
# Community report closure and expiry

## Why

Device coordinates and saved positions are self-reported. A browser cannot
establish that a person is near a report, so voting is paused.

## Where it lives

The incident detail page renders StillThereButtons. The mark route delegates
to packages/domain/src/queries/incident-marks.ts. The worker runs expiry.ts.

## Behavior

Only the authenticated reporter can close an open community report using
NOT_THERE. The detail page explains the pause and offers the reporter a
close button without requesting location. Historical marks remain visible.
DELETE withdraws only the caller’s own mark and never changes report state.

**Expiry**
- A resident report gets `ttlExpiresAt` = creation + 2 hours when it is filed.
- Every 5 minutes the worker expires open resident reports whose
  `ttlExpiresAt` has passed: `status` = `EXPIRED`, plus one `IncidentUpdate`
  per report reading "Expired: no one confirmed it in 2 hours.", each pair in
  one transaction. A failed round is logged and the loop keeps running.
- A round works through due reports in batches of 100 against one cutoff
  time until none are left, so a backlog clears in one round.
- A resident report with no `ttlExpiresAt` (filed by the previous web version
  while a deploy ran, after the migration's backfill) is due 2 hours after it
  was filed.
- Official incidents are never touched by this pass.

## Examples

Owner closure returns 200. An already closed report returns 409. Official
incidents, non-owner votes and all confirmations return 403.

## Verify

Run the still-there and report-expiry integration suites. Check that the
detail page offers closure only to the reporter and asks for no position.

## Constraints & decisions

A row lock serializes closure. The mark, status and timeline entry commit
together. No vote extends expiry or changes the last confirmation. Proximity
voting is paused because a browser cannot prove where it is; see
[ADR-0026](../adr/0026-proximity-voting-paused.md).

## Out of scope

Trusted proximity, moderation and historical reclassification.
