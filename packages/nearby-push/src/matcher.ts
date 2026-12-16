// Push to users near a new incident: docs/specs/alerts/nearby-incident-push.md
// Called by the worker for ingested incidents and, through report.ts, by the
// web app and the worker's sweep for resident reports (ADR-0022).
import {
  AlertSeverity,
  DeliveryChannel,
  DeliveryStatus,
  IncidentSeverity,
  IncidentStatus,
  TargetAudience,
  prisma,
  type Incident,
} from "@project/db";
import { log } from "@project/log";
import { getUserLocations } from "@project/redis";
import { sendWebPush, webPushEnabled, type PushPayload, type PushResult, type PushTarget } from "@project/services";

export const NEARBY_PUSH_RADIUS_MILES = 1;
const METERS_PER_MILE = 1609.34; // the same factor the nearby search uses
export const NEARBY_PUSH_RADIUS_METERS = NEARBY_PUSH_RADIUS_MILES * METERS_PER_MILE;

// The earth radius Redis GEOSEARCH uses, so distances here agree with the
// nearby search's.
const EARTH_RADIUS_METERS = 6372797.560856;

// An incident already closed when first seen is not news.
const PUSHABLE: ReadonlySet<IncidentStatus> = new Set([IncidentStatus.ACTIVE, IncidentStatus.INVESTIGATING]);

// By rank, for the row's color in /alerts.
const ALERT_SEVERITY: Record<IncidentSeverity, AlertSeverity> = {
  CRITICAL: AlertSeverity.EMERGENCY,
  HIGH: AlertSeverity.CRITICAL,
  MEDIUM: AlertSeverity.WARNING,
  LOW: AlertSeverity.INFO,
};

const SEVERITY_WORD: Record<IncidentSeverity, string> = {
  CRITICAL: "Critical",
  HIGH: "High",
  MEDIUM: "Medium",
  LOW: "Low",
};

const MAX_FAILURE_REASON = 500;

// Deliveries in flight at once. Each send has a 10 s timeout, so a slow push
// service holds up a round by seconds, not by (matches × 10 s).
export const DELIVERY_CONCURRENCY = 8;

type Point = { latitude: number; longitude: number };

export function distanceMeters(a: Point, b: Point): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatMiles(meters: number): string {
  const miles = meters / METERS_PER_MILE;
  if (miles < 0.1) return "under 0.1 mi";
  return `${Number(miles.toFixed(1))} mi`;
}

/** Initial great-circle bearing from `from` to `to`, in degrees clockwise from north, [0, 360). */
export function bearingDegrees(from: Point, to: Point): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const lat1 = rad(from.latitude);
  const lat2 = rad(to.latitude);
  const dLon = rad(to.longitude - from.longitude);
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

const COMPASS_POINTS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];

/** One of 8 compass points; each covers 45°, north being 337.5°–22.5°. */
export function compassPoint(bearing: number): string {
  return COMPASS_POINTS[Math.round(bearing / 45) % 8];
}

const FEET_PER_METER = 3.28084;

/** Feet rounded to the nearest 100: 0 means under 50 ft. */
export function roundedFeet(meters: number): number {
  return Math.round((meters * FEET_PER_METER) / 100) * 100;
}

export type NearbyMatch = {
  userId: string;
  distanceMeters: number;
  /** From the user's saved location toward the incident. */
  bearingDegrees: number;
  targets: PushTarget[];
};

/**
 * The subscribed users whose saved location is within the radius of the
 * incident, nearest first. A user absent from `locations` has no saved
 * location and never matches; one absent from `subscribers` has no
 * subscription and never matches.
 */
export function matchNearby(
  incident: Point,
  subscribers: ReadonlyMap<string, PushTarget[]>,
  locations: ReadonlyMap<string, Point>,
  radiusMeters = NEARBY_PUSH_RADIUS_METERS
): NearbyMatch[] {
  const matches: NearbyMatch[] = [];
  for (const [userId, targets] of subscribers) {
    const location = locations.get(userId);
    if (!location || targets.length === 0) continue;
    const distance = distanceMeters(location, incident);
    if (distance <= radiusMeters) {
      matches.push({ userId, distanceMeters: distance, bearingDegrees: bearingDegrees(location, incident), targets });
    }
  }
  return matches.sort((a, b) => a.distanceMeters - b.distanceMeters);
}

export function pushFor(incident: Pick<Incident, "id" | "title" | "severity">, distance: number): PushPayload {
  return {
    title: incident.title,
    body: `${SEVERITY_WORD[incident.severity]} severity · ${formatMiles(distance)} from your saved location`,
    url: `/incident_feed/${incident.id}`,
    tag: `incident-${incident.id}`,
  };
}

export const COMMUNITY_REPORT_TITLE = "Community report";

/** A resident's report: feet and a direction instead of miles and severity. */
export function reportPushFor(
  incident: Pick<Incident, "id" | "title">,
  distance: number,
  bearing: number
): PushPayload {
  const feet = roundedFeet(distance);
  const where =
    feet === 0
      ? "within 100 ft. of your location"
      : `approximately ${feet.toLocaleString("en-US")} ft. ${compassPoint(bearing)} of your location`;
  return {
    title: COMMUNITY_REPORT_TITLE,
    body: `${incident.title} ${where}`,
    url: `/incident_feed/${incident.id}`,
    tag: `incident-${incident.id}`,
  };
}

/**
 * How a resident's report differs from an ingested incident: the reporter is
 * never matched, the wording is `reportPushFor`, and a user who already holds
 * an alert for it is skipped, so the sweep sends nothing the immediate send
 * already sent.
 */
export type ReportOptions = { reporterId: string | null };

export interface NearbyPushDeps {
  enabled: () => boolean;
  locate: (userIds: string[]) => Promise<ReadonlyMap<string, Point>>;
  send: (target: PushTarget, payload: PushPayload) => Promise<PushResult>;
}

// Lazily bound, so a test that replaces one module never touches the others.
export const defaultDeps: NearbyPushDeps = {
  enabled: () => webPushEnabled(),
  locate: (userIds) => getUserLocations(userIds),
  send: (target, payload) => sendWebPush(target, payload),
};

export type NearbyPushSummary = { matched: number; sent: number; failed: number };

/**
 * Called once per ingest round with the incidents that round created, or
 * with one resident's report and `report` set. Updates never reach here.
 * Per-user failures are logged and skipped.
 */
export async function notifyNearbyUsers(
  incidents: Incident[],
  deps: NearbyPushDeps = defaultDeps,
  report?: ReportOptions
): Promise<NearbyPushSummary> {
  const summary: NearbyPushSummary = { matched: 0, sent: 0, failed: 0 };
  const pushable = incidents.filter(
    (incident): incident is Incident & { latitude: number; longitude: number } =>
      PUSHABLE.has(incident.status) &&
      incident.source !== "mta" &&
      incident.latitude !== null &&
      incident.longitude !== null
  );
  if (pushable.length === 0 || !deps.enabled()) return summary;

  const rows = await prisma.pushSubscription.findMany({
    select: { userId: true, endpoint: true, p256dh: true, auth: true },
  });
  if (rows.length === 0) return summary;

  const subscribers = new Map<string, PushTarget[]>();
  for (const { userId, ...target } of rows) {
    const targets = subscribers.get(userId) ?? [];
    targets.push(target);
    subscribers.set(userId, targets);
  }
  const locations = await deps.locate([...subscribers.keys()]);

  const work = pushable.flatMap((incident) =>
    matchNearby(incident, subscribers, locations)
      .filter((match) => !report || match.userId !== report.reporterId)
      .map((match) => ({ incident, match }))
  );
  await inPool(work, DELIVERY_CONCURRENCY, async ({ incident, match }) => {
    try {
      const outcome = await deliver(incident, match, deps, report);
      if (outcome === "skipped") return;
      summary.matched++;
      if (outcome === "sent") summary.sent++;
      else summary.failed++;
    } catch (err) {
      summary.matched++;
      summary.failed++;
      log.error({ err: String(err), incidentId: incident.id, userId: match.userId }, "nearby push: delivery failed");
    }
  });
  return summary;
}

// Runs `task` over `items` with at most `limit` in flight.
async function inPool<T>(items: T[], limit: number, task: (item: T) => Promise<void>) {
  let next = 0;
  const lane = async () => {
    while (next < items.length) await task(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
}

// Records the alert, sends it to every browser the user still owns, then
// settles the log. "sent" when any browser's push service accepted it.
async function deliver(
  incident: Incident,
  match: NearbyMatch,
  deps: NearbyPushDeps,
  report?: ReportOptions
): Promise<"sent" | "failed" | "skipped"> {
  // The sweep sees reports the immediate send already reached; ingest passes
  // each incident once.
  if (report) {
    const already = await prisma.alertLog.count({
      where: { userId: match.userId, alert: { incidentId: incident.id } },
    });
    if (already > 0) return "skipped";
  }

  // Subscriptions were read at the start of the round, and PUT can move an
  // endpoint to another user since: send only to the ones still this user's.
  // A move between this read and the send itself is a known, seconds-wide
  // window (see the spec).
  const owned = await prisma.pushSubscription.findMany({
    where: { userId: match.userId, endpoint: { in: match.targets.map((target) => target.endpoint) } },
    select: { endpoint: true },
  });
  const ownedEndpoints = new Set(owned.map((row) => row.endpoint));
  const targets = match.targets.filter((target) => ownedEndpoints.has(target.endpoint));
  if (targets.length === 0) return "skipped";

  const payload = report
    ? reportPushFor(incident, match.distanceMeters, match.bearingDegrees)
    : pushFor(incident, match.distanceMeters);

  // Alert and its log in one statement, before anything is sent: a sender
  // that dies mid-send leaves a PENDING row that /alerts still shows.
  const alert = await prisma.alert.create({
    data: {
      title: payload.title,
      body: payload.body,
      severity: ALERT_SEVERITY[incident.severity],
      audience: TargetAudience.GEOFENCED_ZONE,
      incidentId: incident.id,
      logs: {
        // The distance is this recipient's, recorded here because it cannot be
        // recovered later: the user's saved location moves, the incident's
        // does not. The feed prints it as "1.4 mi away".
        create: {
          userId: match.userId,
          channel: DeliveryChannel.PUSH,
          status: DeliveryStatus.PENDING,
          distanceMeters: Math.round(match.distanceMeters),
        },
      },
    },
    select: { logs: { select: { id: true } } },
  });

  const results = await Promise.all(
    targets.map((target) =>
      deps.send(target, payload).catch((err): PushResult => ({ ok: false, gone: false, reason: String(err) }))
    )
  );

  const gone = targets.filter((_, index) => {
    const result = results[index];
    return !result.ok && result.gone;
  });
  if (gone.length > 0) {
    await prisma.pushSubscription.deleteMany({
      where: { userId: match.userId, endpoint: { in: gone.map((target) => target.endpoint) } },
    });
  }

  const delivered = results.some((result) => result.ok);
  const reasons = results.flatMap((result) => (result.ok ? [] : [result.reason]));
  await prisma.alertLog.update({
    where: { id: alert.logs[0].id },
    data: delivered
      ? { status: DeliveryStatus.SENT }
      : { status: DeliveryStatus.FAILED, failureReason: [...new Set(reasons)].join(" ").slice(0, MAX_FAILURE_REASON) },
  });
  return delivered ? "sent" : "failed";
}
