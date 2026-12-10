/** 
 * INCIDENT DATABASE QUERIES:
 * 
 * What this file does:
 * 
 * 1. listNearbyIncidents(input)
 *     - Finds the active incidents near the user so the app can show them as pins on the map.
 *     - Redis finds which incidents are close by, then Postgres gives us their details.
 * 
 * 2. getIncidentById(id)
 *      - Looks up one incident by its ID, for the detail view when a user taps a pin.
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
 */

import { prisma, IncidentStatus, IncidentSeverity, IncidentCategory } from "@project/db";
import { getIncidentIdsInRadius, isRedisConfigured } from "@project/redis";
import {
  ListActiveIncidentsInput,
  ListNearbyIncidentsInput,
  ListRecentIncidentsInput,
} from "../zod_schemas/incidents";

function distanceMiles(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 3958.8;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}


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
  latitude: number;
  longitude: number;
  createdAt: Date;
};

export type IncidentPin = {
  id: string;
  title: string;
  description: string | null;
  address: string | null;
  status: IncidentStatus;
  category: IncidentCategory;
  severity: IncidentSeverity;
  latitude: number;
  longitude: number;
  createdAt: Date;
};

export async function listNearbyIncidents(
  input: ListNearbyIncidentsInput,
): Promise<IncidentPin[]> {
  if (!isRedisConfigured) {
    const active = await prisma.incident.findMany({
      where: {
        status: { in: [IncidentStatus.ACTIVE, IncidentStatus.INVESTIGATING] },
      },
      select: {
        id: true,
        title: true,
        description: true,
        address: true,
        status: true,
        category: true,
        severity: true,
        latitude: true,
        longitude: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });

    return active
      .map((incident) => ({
        incident,
        dist: distanceMiles(input.latitude, input.longitude, incident.latitude, incident.longitude),
      }))
      .filter((entry) => entry.dist <= input.radiusInMiles)
      .sort((a, b) => a.dist - b.dist)
      .slice(0, input.limit)
      .map((entry) => entry.incident);
  }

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
    },
    select: {
      id: true,
      title: true,
      description: true,
      address: true,
      status: true,
      category: true,
      severity: true,
      latitude: true,
      longitude: true,
      createdAt: true,
    }
  });

  // 3. Postgres doesn't keep Redis's order, so put them back in Redis's order (closest to the user first)
  return incidents.sort(
    (a, b) => incidentIds.indexOf(a.id) - incidentIds.indexOf(b.id)
  );
}

export async function getIncidentById(id: string) {
    return prisma.incident.findUnique({
        where : { id },
        include : { alerts : true, updates: true },
    });
}

export async function listActiveIncidents(
  input: ListActiveIncidentsInput = {}
): Promise<IncidentListItem[]> {
  const limit = input.limit ?? 25;

  const incidents = await prisma.incident.findMany({
    where: {
      status: { in: [IncidentStatus.ACTIVE, IncidentStatus.INVESTIGATING] },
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
  description: string | null;
  severity: IncidentSeverity;
  category: IncidentCategory;
  address: string | null;
  latitude: number;
  longitude: number;
  createdAt: Date;
  updatedAt: Date;
  /** How many dispatcher updates this incident has — the feed card's "N reports". */
  updateCount: number;
};

export async function listRecentIncidents(
  input: ListRecentIncidentsInput = {}
): Promise<RecentIncident[]> {
  const rows = await prisma.incident.findMany({
    where: {
      status: { in: [IncidentStatus.ACTIVE, IncidentStatus.INVESTIGATING] },
      ...(input.category ? { category: input.category } : {}),
    },
    select: {
      id: true,
      title: true,
      description: true,
      severity: true,
      category: true,
      address: true,
      latitude: true,
      longitude: true,
      createdAt: true,
      updatedAt: true,
      _count: { select: { updates: true } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: RECENT_INCIDENTS_LIMIT,
  });

  // _count is flattened here so callers never carry Prisma's shape.
  return rows.map(({ _count, ...incident }) => ({ ...incident, updateCount: _count.updates }));
}

export async function getIncidentDetail(id: string) {
  return prisma.incident.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      category: true,
      severity: true,
      status: true,
      address: true,
      description: true,
      createdAt: true,
      updates: {
        select: { id: true, message: true, createdAt: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
    },
  });
}
