import { prisma, IncidentCategory, IncidentSeverity, type Incident } from "@project/db";
import { indexIncident } from "@project/redis";
import { log } from "@project/log";
import type { IngestRecord } from "./ingest/types";

/**
 * Saves a public-feed record keyed by externalId: creates it (and indexes its
 * coordinates) or updates the status of the existing row. A created row is
 * returned so the round can push it to nearby users; an update never is.
 */
export type UpsertOutcome = { outcome: "created"; incident: Incident } | { outcome: "updated" };

export async function upsertIncident(rec: IngestRecord): Promise<UpsertOutcome> {
    const existing = await prisma.incident.findUnique({ where: { externalId: rec.externalId } });
    if (existing) {
        if (existing.status !== rec.status) {
            await prisma.incident.update({
                where: { id: existing.id },
                data: { status: rec.status, resolvedAt: rec.status === "RESOLVED" ? new Date() : null },
            });
        }
        return { outcome: "updated" };
    }
    const created = await prisma.incident.create({
        data: { ...rec, resolvedAt: rec.status === "RESOLVED" ? new Date() : null },
    });
    try {
        await indexIncident(created.id, created.latitude, created.longitude);
    } catch (err) {
        log.warn({ err: String(err), id: created.id }, "incident saved but coordinate indexing failed");
    }
    return { outcome: "created", incident: created };
}

/** Resolves a source's still-active incidents that the source no longer reports. */
export async function resolveMissing(source: string, currentExternalIds: string[]) {
    const { count } = await prisma.incident.updateMany({
        where: { source, status: "ACTIVE", externalId: { notIn: currentExternalIds } },
        data: { status: "RESOLVED", resolvedAt: new Date() },
    });
    return count;
}

/**
 * Resolves a source's open incidents created at or before `createdBefore`:
 * ones the source's request window no longer covers, so no later round
 * would ever see them close. `keep` holds the externalIds the round just
 * fetched; those are current by definition and are never aged out.
 */
export async function resolveAgedOut(source: string, createdBefore: Date, now: Date = new Date(), keep: string[] = []) {
    const { count } = await prisma.incident.updateMany({
        where: {
            source,
            status: { in: ["ACTIVE", "INVESTIGATING"] },
            createdAt: { lte: createdBefore },
            ...(keep.length > 0 ? { externalId: { notIn: keep } } : {}),
        },
        data: { status: "RESOLVED", resolvedAt: now },
    });
    return count;
}

/**
 * Persists a new incident to PostgreSQL and indexes its coordinates in Redis.
 * Called by the scanner when the CAD feed reports a new event.
 */
export async function createIncident(data : {
    title: string;
    category: IncidentCategory;
    severity: IncidentSeverity;
    longitude: number;
    latitude: number;
    address?: string;
    description?: string;
    externalId?: string;
    source?: string;
}) {
    const incident = await prisma.incident.create({ data });

    await indexIncident(incident.id, incident.latitude, incident.longitude);

    return incident;
}
