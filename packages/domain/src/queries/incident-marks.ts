import { prisma, IncidentStatus, MarkAnswer, type PrismaClient } from "@project/db";
import type { MarkIncidentInput } from "../zod_schemas/incidents";
import { USER_REPORT_SOURCE } from "./incidents";

/** A resident report expires this long after it was filed; nothing extends it. */
export const REPORT_TTL_MS = 2 * 60 * 60 * 1000;

export const REPORTER_CLOSED_MESSAGE = "Closed by the person who reported it.";

const OPEN_STATUSES: IncidentStatus[] = [IncidentStatus.ACTIVE, IncidentStatus.INVESTIGATING];

export type MarkSummary = {
  status: IncidentStatus;
  /** Current Still there answers. */
  stillThere: number;
  /** Not there answers given after the last Still there. Nothing adds one now: voting is paused. */
  notThere: number;
  lastConfirmedAt: Date | null;
  /** The viewer's own current answer. */
  yourAnswer: MarkAnswer | null;
};

export type MarkRefusal = "NOT_FOUND" | "NOT_MARKABLE" | "CLOSED";

export type MarkOutcome = { ok: true; summary: MarkSummary } | { ok: false; reason: MarkRefusal };

// The interactive-transaction client and the root client both run raw SQL.
type Db = Pick<PrismaClient, "$queryRaw">;

type SummaryRow = {
  status: IncidentStatus;
  lastConfirmedAt: Date | string | null;
  stillThere: number;
  notThere: number;
  yourAnswer: MarkAnswer | null;
};

export async function getMarkSummary(
  incidentId: string,
  userId: string,
  db: Db = prisma,
): Promise<MarkSummary | null> {
  // One statement, so every field comes from one snapshot. Separate queries
  // could straddle a Still there and show counts that never existed together
  // (the old Not there count beside the new confirmation).
  const rows = await db.$queryRaw<SummaryRow[]>`
    SELECT
      i."status"::text AS "status",
      i."lastConfirmedAt",
      (SELECT count(*)::int FROM "IncidentMark" m
        WHERE m."incidentId" = i."id" AND m."answer" = 'STILL_THERE') AS "stillThere",
      (SELECT count(*)::int FROM "IncidentMark" m
        WHERE m."incidentId" = i."id" AND m."answer" = 'NOT_THERE'
          AND (i."lastConfirmedAt" IS NULL OR m."answeredAt" > i."lastConfirmedAt")) AS "notThere",
      (SELECT m."answer"::text FROM "IncidentMark" m
        WHERE m."incidentId" = i."id" AND m."userId" = ${userId}) AS "yourAnswer"
    FROM "Incident" i
    WHERE i."id" = ${incidentId}`;

  const row = rows[0];
  if (!row) return null;

  return {
    status: row.status,
    stillThere: Number(row.stillThere),
    notThere: Number(row.notThere),
    lastConfirmedAt: toDate(row.lastConfirmedAt),
    yourAnswer: row.yourAnswer,
  };
}

// A raw TIMESTAMP(3) column has no zone; Prisma stores UTC, so read it as UTC
// whichever form the driver hands back.
function toDate(value: Date | string | null): Date | null {
  if (value === null) return null;
  if (value instanceof Date) return value;
  return new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value.replace(" ", "T")}Z`);
}

export async function markIncident(
  userId: string,
  incidentId: string,
  input: MarkIncidentInput,
  clock: () => Date = () => new Date(),
): Promise<MarkOutcome> {
  return prisma.$transaction(async (tx) => {
    // Serialize owner closure with expiry and other closure attempts.
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Incident" WHERE "id" = ${incidentId} FOR UPDATE`;
    if (locked.length === 0) return { ok: false, reason: "NOT_FOUND" } as const;

    const incident = await tx.incident.findUniqueOrThrow({
      where: { id: incidentId },
      select: {
        source: true,
        status: true,
        reporterId: true,
        lastConfirmedAt: true,
      },
    });

    // Official incidents are opened and closed by their sources.
    if (incident.source !== USER_REPORT_SOURCE) return { ok: false, reason: "NOT_MARKABLE" } as const;
    if (!OPEN_STATUSES.includes(incident.status)) return { ok: false, reason: "CLOSED" } as const;

    // Browser and saved coordinates cannot establish proximity.
    if (incident.reporterId !== userId || input.answer !== MarkAnswer.NOT_THERE) {
      return { ok: false, reason: "NOT_MARKABLE" } as const;
    }

    // Strictly after a confirmation kept from before the pause, even one a
    // fast clock stamped ahead of this one: the summary counts a Not there
    // only when it comes after the last confirmation.
    const confirmed = incident.lastConfirmedAt;
    let now = clock();
    if (confirmed && now <= confirmed) now = new Date(confirmed.getTime() + 1);

    await tx.incidentMark.upsert({
      where: { incidentId_userId: { incidentId, userId } },
      create: { incidentId, userId, answer: input.answer, answeredAt: now },
      update: { answer: input.answer, answeredAt: now },
    });
    await tx.incident.update({
      where: { id: incidentId },
      data: { status: IncidentStatus.RESOLVED, resolvedAt: now },
    });
    await tx.incidentUpdate.create({
      data: { incidentId, message: REPORTER_CLOSED_MESSAGE, createdAt: now },
    });

    return { ok: true, summary: (await getMarkSummary(incidentId, userId, tx))! } as const;
  });
}

/** Deletes the user's answer, if any. 404 only for an unknown incident. */
export async function unmarkIncident(userId: string, incidentId: string): Promise<MarkSummary | null> {
  return prisma.$transaction(async (tx) => {
    const exists = await tx.incident.findUnique({ where: { id: incidentId }, select: { id: true } });
    if (!exists) return null;

    // Only the answer goes: the report's state and expiry never moved because of it.
    await tx.incidentMark.deleteMany({ where: { incidentId, userId } });
    return getMarkSummary(incidentId, userId, tx);
  });
}
