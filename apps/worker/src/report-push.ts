// Push a resident's report to users near it: docs/specs/alerts/nearby-incident-push.md
import { IncidentStatus, prisma } from "@project/db";
import { log } from "@project/log";
import type { JobMessage } from "@project/services";
import { notifyNearbyUsers, type NearbyPushDeps, type NearbyPushSummary } from "./nearby-push";

const USER_REPORT_SOURCE = "USER_REPORT";
const OPEN: ReadonlySet<IncidentStatus> = new Set([IncidentStatus.ACTIVE, IncidentStatus.INVESTIGATING]);

const NOTHING: NearbyPushSummary = { matched: 0, sent: 0, failed: 0 };

/**
 * Handles one `incident.reported` job. The message carries only the id; the
 * report is re-read here, so a stale or forged message changes nothing. An
 * unknown id, an incident that isn't a resident report, or one already
 * closed matches nobody.
 */
export async function handleIncidentReported(msg: JobMessage, deps?: NearbyPushDeps): Promise<NearbyPushSummary> {
  if (typeof msg.incidentId !== "string") {
    log.warn({ type: msg.type }, "report push: job has no incidentId — discarding");
    return NOTHING;
  }
  const incident = await prisma.incident.findUnique({ where: { id: msg.incidentId } });
  if (!incident || incident.source !== USER_REPORT_SOURCE || !OPEN.has(incident.status)) return NOTHING;

  const summary = await notifyNearbyUsers([incident], deps, { reporterId: incident.reporterId });
  log.info({ incidentId: incident.id, ...summary }, "report push done");
  return summary;
}
