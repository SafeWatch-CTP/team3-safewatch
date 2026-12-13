// Push a resident's report to users near it: docs/specs/alerts/nearby-incident-push.md
//
// Two paths, one matcher (ADR-0022). The web app calls notifyAboutReport once
// a report's 201 has been sent. The worker runs runReportPushRound as a
// backstop for a send that never ran or never finished.
import { IncidentStatus, prisma, type Incident } from "@project/db";
import { log } from "@project/log";
import { defaultDeps, notifyNearbyUsers, type NearbyPushDeps, type NearbyPushSummary } from "./matcher";

// Mirrors USER_REPORT_SOURCE in packages/domain, which the worker can't import.
const USER_REPORT_SOURCE = "USER_REPORT";
const OPEN_STATUSES: IncidentStatus[] = [IncidentStatus.ACTIVE, IncidentStatus.INVESTIGATING];
const OPEN: ReadonlySet<IncidentStatus> = new Set(OPEN_STATUSES);

const MINUTE_MS = 60_000;
/** The sweep leaves a report alone this long, so it never runs alongside the immediate send. */
export const REPORT_PUSH_GRACE_MS = 2 * MINUTE_MS;
/** A report older than this is no longer news, and nothing pushes it. */
export const REPORT_PUSH_WINDOW_MS = 15 * MINUTE_MS;

const NOTHING: NearbyPushSummary = { matched: 0, sent: 0, failed: 0 };

function pushReport(incident: Incident, deps: NearbyPushDeps): Promise<NearbyPushSummary> {
  return notifyNearbyUsers([incident], deps, { reporterId: incident.reporterId });
}

/**
 * Pushes one resident report to the users near it, the reporter excluded.
 * Only the id is passed; the report is re-read here. An unknown id, an
 * incident that isn't a resident report, or one already closed matches
 * nobody. A user who already holds an alert for it is skipped, so calling
 * this twice for one report sends nothing twice.
 */
export async function notifyAboutReport(
  incidentId: string,
  deps: NearbyPushDeps = defaultDeps
): Promise<NearbyPushSummary> {
  if (!deps.enabled()) return NOTHING;
  const incident = await prisma.incident.findUnique({ where: { id: incidentId } });
  if (!incident || incident.source !== USER_REPORT_SOURCE || !OPEN.has(incident.status)) return NOTHING;

  const summary = await pushReport(incident, deps);
  log.info({ incidentId, ...summary }, "report push done");
  return summary;
}

export type ReportPushRoundSummary = NearbyPushSummary & { reports: number };

/**
 * The backstop sweep: every open resident report filed between 15 and 2
 * minutes before `now`, oldest first. Normally the immediate send already
 * reached everyone and this sends nothing. A report whose push fails as a
 * whole is logged, and the sweep moves on to the next.
 */
export async function runReportPushRound(
  now: Date = new Date(),
  deps: NearbyPushDeps = defaultDeps
): Promise<ReportPushRoundSummary> {
  const total: ReportPushRoundSummary = { reports: 0, ...NOTHING };
  if (!deps.enabled()) return total;

  const reports = await prisma.incident.findMany({
    where: {
      source: USER_REPORT_SOURCE,
      status: { in: OPEN_STATUSES },
      createdAt: {
        gte: new Date(now.getTime() - REPORT_PUSH_WINDOW_MS),
        lte: new Date(now.getTime() - REPORT_PUSH_GRACE_MS),
      },
    },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });

  // Delivering one report takes seconds, so each report is re-read when its
  // turn comes: one closed, or aged past the window, while an earlier one was
  // sending is skipped. The clock advances from `now` by real elapsed time,
  // so a test's fixed `now` still works.
  const startedAt = Date.now();
  const current = () => now.getTime() + (Date.now() - startedAt);

  for (const { id } of reports) {
    total.reports++;
    try {
      const incident = await prisma.incident.findUnique({ where: { id } });
      // The matcher skips it if it has closed since; this only drops a deleted row.
      if (!incident) continue;
      if (incident.createdAt.getTime() < current() - REPORT_PUSH_WINDOW_MS) continue;
      const summary = await pushReport(incident, deps);
      total.matched += summary.matched;
      total.sent += summary.sent;
      total.failed += summary.failed;
    } catch (err) {
      log.error({ err: String(err), incidentId: id }, "report push sweep: report failed");
    }
  }
  if (total.matched > 0) log.info(total, "report push sweep done");
  return total;
}
