---
type: feature
---
# Community report closure and expiry

## Why

Device coordinates and saved positions are self-reported. A browser cannot
establish that a person is near a report, so voting is paused.

## Where it lives

- `apps/web/app/incident_feed/[id]/page.tsx` — the detail page, which renders
  `still-there-section.tsx` and `still-there-buttons.tsx`.
- `apps/web/app/api/v1/incidents/[id]/mark/route.ts` — `PUT` and `DELETE`.
- `packages/domain/src/queries/incident-marks.ts` — closure, withdrawal and
  the mark summary.
- `apps/worker/src/expiry.ts` — the expiry pass.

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

| State / input | Behavior |
|---|---|
| Reporter sends Not there on their open report, with no position | 200; status `RESOLVED`, one update "Closed by the person who reported it." |
| Reporter sends Not there on a report that is already closed | 409 `CONFLICT`, nothing written |
| Another user sends Not there on an open community report | 403 `NOT_MARKABLE`, nothing written |
| Anyone, the reporter included, sends Still there on an open community report | 403 `NOT_MARKABLE`, nothing written |
| Reporter closes a report whose kept confirmation a fast clock stamped ahead | 200; the closing mark is stamped after that confirmation, so the summary counts it in `notThere` |
| Any answer on an official incident | 403 `NOT_MARKABLE`, nothing written |
| A position in the body | Ignored; the outcome is the same as without one |
| An answer outside the enum | 400 `VALIDATION_ERROR`, nothing written |
| Unknown incident id, on `PUT` or `DELETE` | 404 `NOT_FOUND` |
| No session | 401 `UNAUTHORIZED`, nothing written |
| Two closures by the reporter at once | One 200, one 409; one timeline update |
| Report filed 2 hours ago, still open | The next expiry round sets `EXPIRED` and adds one update |

## Verify

- `pnpm vitest run tests/integration/still-there.test.ts tests/integration/report-expiry.test.ts`
- Open a report you filed on its detail page: the close button shows and the
  browser asks for no location. Open someone else's: no close button.

## Constraints & decisions

- A row lock serializes closure. The mark, status and timeline entry commit
  together. No vote extends expiry or changes the last confirmation.
- The closing mark is stamped strictly after `lastConfirmedAt`, which reports
  confirmed before the pause still carry. The summary counts a Not there only
  when it follows the last confirmation, and servers' clocks can disagree.
- Proximity voting is paused because a browser cannot prove where it is; see
  [ADR-0026](../../adr/0026-proximity-voting-paused.md).
- **403 for a refused answer, not 404.** A community report is shown to
  every signed-in user on the map and in the feed, so refusing an answer
  confirms nothing a non-reporter can't already see. 404 stays reserved for
  an id that names no incident.

## Out of scope

Trusted proximity, moderation and historical reclassification.
