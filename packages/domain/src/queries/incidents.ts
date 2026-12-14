/** 
 * INCIDENT DATABASE QUERIES:
 * 
 * What this file does:
 * 
 * 1. listNearbyIncidents(input)
 *     - Finds the active incidents near the user so the app can show them as pins on the map.
 *     - Redis finds which incidents are close by, then Postgres gives us their details.
 * 
 * 2. getIncidentById(id, userId)
 *      - Looks up one incident by its ID, for the detail view when a user taps a pin.
 *      - Its alerts are only the ones that reached this user: an alert is a
 *        per-user record (a nearby push carries that user's distance).
 * 
 * 3. listActiveIncidents(input)
 *      - Lists active incidents across the whole city, most severe first, for the home page
 *        feed and the map above it (each item carries its coordinates).
 *
 * 4. listRecentIncidents(input)
 *      - Lists active incidents newest first, optionally one category, for the Feed tab.
 *
 * 5. getIncidentDetail(id)
 *      - One incident with its timeline for the Feed tab's detail page. Unlike
 *        getIncidentById it leaves out the alerts, which are per-user records.
 *
 * 6. createSelfReport(userId, input)
 *      - Writes one community report filed by a signed-in user and indexes its
 *        coordinates, for POST /api/v1/incidents. It expires REPORT_TTL_MS
 *        after filing.
 *
 */

import { prisma, IncidentStatus, IncidentSeverity, IncidentCategory } from "@project/db";
import { getIncidentIdsInRadius, indexIncident } from "@project/redis";
import { log } from "@project/log";
import {
  CreateSelfReportInput,
  ListActiveIncidentsInput,
  IncidentFeedPageInput,
  ListNearbyIncidentsInput,
  ListRecentIncidentsInput,
} from "../zod_schemas/incidents";
import { REPORT_TTL_MS } from "./incident-marks";


// Marks an incident as filed by a user, not ingested from a public feed
export const USER_REPORT_SOURCE = "USER_REPORT";

export const incidentSeverityOrder: Record<IncidentSeverity, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

export type IncidentListItem = {
  id: string;
  title: string;
  status: IncidentStatus;
  severity: IncidentSeverity;
  category: IncidentCategory;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  createdAt: Date;
};

export type IncidentPin = {
  id: string;
  title: string;
  category: IncidentCategory;
  severity: IncidentSeverity;
  latitude: number | null;
  longitude: number | null;
  createdAt: Date;
};

export function hasCoordinates<T extends { latitude: number | null; longitude: number | null }>(
  incident: T
): incident is T & { latitude: number; longitude: number } {
  return incident.latitude !== null && incident.longitude !== null;
}

const publicSourceLabel = (source: string | null): "MTA" | null => source === "mta" ? "MTA" : null;

export async function listNearbyIncidents(
  input: ListNearbyIncidentsInput,
): Promise<IncidentPin[]> {

  // 1. Query Redis in-memory spatial index for incident IDs (nearest first)
  const nearbyIncidentIds = await getIncidentIdsInRadius(input.latitude, input.longitude, input.radiusInMiles * 1609.34);

  if(!nearbyIncidentIds || nearbyIncidentIds.length === 0) {
    return [];
  }

  // 2. Fetch active incidents from Postgres, the source of truth
  const incidentIds = nearbyIncidentIds.slice(0, input.limit).map((r) => r.member);

  const incidents = await prisma.incident.findMany({
    where: {
      id: {in: incidentIds},
      status: {in: [IncidentStatus.ACTIVE, IncidentStatus.INVESTIGATING]},
      latitude: { not: null },
      longitude: { not: null },
    },
    select: {
      id: true,
      title: true,
      category: true,
      severity: true,
      latitude: true,
      longitude: true,
      createdAt: true,
    }
  });

  // 3. Postgres doesn't keep Redis's order, so put them back in Redis's order (closest to the user first)
  return incidents.filter(hasCoordinates).sort(
    (a, b) => incidentIds.indexOf(a.id) - incidentIds.indexOf(b.id)
  );
}

export async function getIncidentById(id: string, userId: string) {
    return prisma.incident.findUnique({
        where : { id },
        select: {
            id: true, title: true, description: true, category: true, status: true, severity: true,
            address: true, latitude: true, longitude: true, source: true, createdAt: true,
            resolvedAt: true, verifiedAt: true, ttlExpiresAt: true, lastConfirmedAt: true,
            aiSummary: true, aiBrief: true, aiBriefAt: true,
            updates: { select: { id: true, message: true, createdAt: true } },
            alerts: {
                where: { logs: { some: { userId } } },
                select: { id: true, title: true, body: true, severity: true, status: true, createdAt: true },
            },
        },
    });
}

export async function listActiveIncidents(
  input: ListActiveIncidentsInput = {}
): Promise<IncidentListItem[]> {
  const limit = input.limit ?? 25;

  const incidents = await prisma.incident.findMany({
    where: {
      status: { in: [IncidentStatus.ACTIVE, IncidentStatus.INVESTIGATING] },
      latitude: { not: null },
      longitude: { not: null },
    },
    select: {
      id: true,
      title: true,
      status: true,
      severity: true,
      category: true,
      address: true,
      latitude: true,
      longitude: true,
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return incidents
    .sort((a, b) => {
      const severityDelta =
        incidentSeverityOrder[b.severity] - incidentSeverityOrder[a.severity];

      if (severityDelta !== 0) return severityDelta;

      return b.createdAt.getTime() - a.createdAt.getTime();
    })
    .slice(0, limit);
}

export const RECENT_INCIDENTS_LIMIT = 50;

export type RecentIncident = {
  id: string;
  title: string;
  status: IncidentStatus;
  description: string | null;
  severity: IncidentSeverity;
  category: IncidentCategory;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  createdAt: Date;
  /**
   * When the newest timeline update was posted, null with none: the feed
   * card's "Updated" line. Not the row's updatedAt, which every background
   * write (AI summary attempts, ingest edits) also moves.
   */
  lastUpdateAt: Date | null;
  /** The generated one-line summary, null until the worker writes it. */
  aiSummary: string | null;
  /** How many dispatcher updates this incident has — the feed card's "N reports". */
  updateCount: number;
  /** Filed by a resident (source USER_REPORT): docs/specs/incidents/community-report-label.md */
  isCommunityReport: boolean;
  sourceLabel: "MTA" | null;
};

// Pages get this boolean, never the raw source string.
const isCommunityReport = (source: string | null) => source === USER_REPORT_SOURCE;

const recentIncidentSelect = {
  id: true,
  title: true,
  status: true,
  description: true,
  severity: true,
  category: true,
  address: true,
  latitude: true,
  longitude: true,
  createdAt: true,
  aiSummary: true,
  source: true,
  _count: { select: { updates: true } },
  // The newest update only; (incidentId, createdAt) is indexed. The id
  // breaks a tie the way the detail page's timeline does.
  // The orderBy is cast to a mutable array: the outer `as const` would make
  // it readonly, which Prisma's select type rejects.
  updates: {
    select: { createdAt: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }] as { createdAt?: "desc"; id?: "desc" }[],
    take: 1,
  },
} as const;

const newestFirst = [{ createdAt: "desc" as const }, { id: "desc" as const }];

type RecentIncidentRow = Omit<RecentIncident, "updateCount" | "lastUpdateAt" | "isCommunityReport" | "sourceLabel"> & {
  source: string | null;
  _count: { updates: number };
  updates: { createdAt: Date }[];
};

// _count and updates are flattened and source turned into a boolean here, so
// callers never carry Prisma's shape or the internal source names.
function toRecentIncident({ _count, updates, source, ...incident }: RecentIncidentRow): RecentIncident {
  return {
    ...incident,
    lastUpdateAt: updates[0]?.createdAt ?? null,
    updateCount: _count.updates,
    isCommunityReport: isCommunityReport(source),
    sourceLabel: publicSourceLabel(source),
  };
}

export type LocatedIncident = RecentIncident & { latitude: number; longitude: number };

// The map's pins: docs/specs/incidents/incident-map.md. The coordinate filter
// is in the query so location-less MTA alerts can't take the 50 places.
export async function listMapIncidents(): Promise<LocatedIncident[]> {
  const rows = await prisma.incident.findMany({
    where: {
      status: { in: [IncidentStatus.ACTIVE, IncidentStatus.INVESTIGATING] },
      latitude: { not: null },
      longitude: { not: null },
    },
    select: recentIncidentSelect,
    orderBy: newestFirst,
    take: RECENT_INCIDENTS_LIMIT,
  });
  return rows.map(toRecentIncident).filter(hasCoordinates);
}

export async function listRecentIncidents(
  input: ListRecentIncidentsInput = {}
): Promise<RecentIncident[]> {
  const page = await listIncidentFeedPage(input);
  return page.incidents;
}

export async function listIncidentFeedPage(input: IncidentFeedPageInput = {}) {
  const search = input.q?.replace(/[\\%_]/g, "\\$&");
  const rows = await prisma.incident.findMany({
    where: {
      status: { in: [IncidentStatus.ACTIVE, IncidentStatus.INVESTIGATING] },
      ...(input.category ? { category: input.category } : {}),
      ...(search ? {
        AND: { OR: [
          { title: { contains: search, mode: "insensitive" } },
          { description: { contains: search, mode: "insensitive" } },
          { address: { contains: search, mode: "insensitive" } },
        ] },
      } : {}),
      ...(input.before ? {
        OR: [
          { createdAt: { lt: new Date(input.before.createdAt) } },
          { createdAt: new Date(input.before.createdAt), id: { lt: input.before.id } },
        ],
      } : {}),
    },
    select: recentIncidentSelect,
    orderBy: newestFirst,
    take: RECENT_INCIDENTS_LIMIT + 1,
  });

  const incidents = rows.slice(0, RECENT_INCIDENTS_LIMIT).map(toRecentIncident);
  const last = incidents.at(-1);
  return {
    incidents,
    next: rows.length > RECENT_INCIDENTS_LIMIT && last
      ? { createdAt: last.createdAt.toISOString(), id: last.id }
      : null,
  };
}

export async function getIncidentDetail(id: string) {
  const row = await prisma.incident.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      category: true,
      severity: true,
      status: true,
      address: true,
      latitude: true,
      longitude: true,
      description: true,
      aiSummary: true,
      aiSummaryAt: true,
      aiBrief: true,
      aiBriefAt: true,
      createdAt: true,
      // Read for isCommunityReport (docs/specs/incidents/community-report-label.md)
      // and Still there / Not there (docs/specs/incidents/still-there.md). The
      // page turns reporterId into "is this the viewer?" and never sends it on.
      source: true,
      reporterId: true,
      lastConfirmedAt: true,
      ttlExpiresAt: true,
      updates: {
        select: { id: true, message: true, createdAt: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
    },
  });
  if (!row) return null;

  const { source, ...incident } = row;
  return {
    ...incident,
    isCommunityReport: isCommunityReport(source),
    sourceLabel: publicSourceLabel(source),
  };
}

/** Writes a community report and indexes its coordinates.
 * The reporter comes from the session, never the body. See
 * docs/specs/incidents/self-report.md.
 */

export async function createSelfReport(userId: string, input: CreateSelfReportInput) {
  // Serialize admission and insertion across replicas on the reporter row.
  // READ COMMITTED gives the count a fresh snapshot after waiting for the lock.
  const incident = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
    const [time] = await tx.$queryRaw<{ now: number }[]>`SELECT (extract(epoch FROM clock_timestamp()) * 1000)::float8 AS now`;
    const now = new Date(time!.now);
    const recent = await tx.incident.count({
      where: {
        reporterId: userId, source: USER_REPORT_SOURCE,
        createdAt: { gt: new Date(now.getTime() - 60_000) },
      },
    });
    if (recent >= 5) return null;

    return tx.incident.create({
      data: {
        title: input.title,
        category: input.category,
        severity: input.severity,
        description: input.description,
        address: input.address,
        latitude: input.latitude,
        longitude: input.longitude,
        // Set here, never from the body: source marks the row as filed by a
        // user rather than ingested, and the reporter is the session user.
        // externalId and verifiedAt stay null. The worker expires the report
        // at ttlExpiresAt
        // (docs/specs/incidents/still-there.md).
        source: USER_REPORT_SOURCE,
        reporterId: userId,
        status: IncidentStatus.ACTIVE,
        createdAt: now,
        ttlExpiresAt: new Date(now.getTime() + REPORT_TTL_MS),
      },
      select: {
        id: true,
        title: true,
        category: true,
        severity: true,
        status: true,
        description: true,
        address: true,
        latitude: true,
        longitude: true,
        source: true,
        createdAt: true,
      },
    });
  }, { isolationLevel: "ReadCommitted" });
  if (!incident) return null;

  // Postgres is the source of truth and the feed reads it directly, so a failed
  // index degrades radius search until the next write rather than the request.
  try {
    await indexIncident(incident.id, input.latitude, input.longitude);
  } catch (err) {
    log.warn({ err: String(err), id: incident.id }, "report saved but coordinate indexing failed");
  }

  return incident;
}
