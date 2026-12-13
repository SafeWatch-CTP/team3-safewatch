/**
 * STILL THERE / NOT THERE: answers on resident reports
 * Behavior: docs/specs/incidents/still-there.md
 *
 * 1. markIncident(userId, incidentId, input)
 *      - Saves a user's answer, confirms the report or closes it.
 * 2. unmarkIncident(userId, incidentId)
 *      - Takes a user's answer back. Undoes nothing the answer caused.
 * 3. getMarkSummary(incidentId, userId)
 *      - The counts the detail page shows, and the viewer's own answer.
 */

import { prisma, IncidentStatus, MarkAnswer, type PrismaClient } from "@project/db";
import { milesBetween } from "../geo";
import type { MarkIncidentInput } from "../zod_schemas/incidents";
import { USER_REPORT_SOURCE } from "./incidents";

/** Only users this close to a report (by device position) can answer. */
export const MARK_RADIUS_MILES = 0.5;
/** Not there marks since the last Still there that close a report. */
export const NOT_THERE_TO_RESOLVE = 3;
/** A resident report expires this long after it was filed or last confirmed. */
export const REPORT_TTL_MS = 2 * 60 * 60 * 1000;

export const CROWD_CLOSED_MESSAGE = `Closed: ${NOT_THERE_TO_RESOLVE} people nearby said it's no longer there.`;
export const REPORTER_CLOSED_MESSAGE = "Closed by the person who reported it.";

const OPEN_STATUSES: IncidentStatus[] = [IncidentStatus.ACTIVE, IncidentStatus.INVESTIGATING];

export type MarkSummary = {
  status: IncidentStatus;
  /** Current Still there answers. */
  stillThere: number;
  /** Not there answers given after the last Still there: the ones that count toward closing. */
  notThere: number;
  lastConfirmedAt: Date | null;
  /** The viewer's own current answer. */
  yourAnswer: MarkAnswer | null;
};

export type MarkRefusal = "NOT_FOUND" | "NOT_MARKABLE" | "CLOSED" | "POSITION_REQUIRED" | "TOO_FAR";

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
    // Every answer on one report waits its turn on the report's row. Without
    // the lock, two answers that each make the count 3 can both miss the
    // other's uncommitted mark and neither closes the report.
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Incident" WHERE "id" = ${incidentId} FOR UPDATE`;
    if (locked.length === 0) return { ok: false, reason: "NOT_FOUND" } as const;

    const incident = await tx.incident.findUniqueOrThrow({
      where: { id: incidentId },
      select: {
        source: true,
        status: true,
        latitude: true,
        longitude: true,
        reporterId: true,
        ttlExpiresAt: true,
        lastConfirmedAt: true,
      },
    });


    // Official incidents are opened and closed by their sources.
    if (incident.source !== USER_REPORT_SOURCE) return { ok: false, reason: "NOT_MARKABLE" } as const;
    if (!OPEN_STATUSES.includes(incident.status)) return { ok: false, reason: "CLOSED" } as const;

    // The reporter has already seen it and has often left by the time it
    // clears, so their own Not there skips the radius. Nothing else does.
    const reporterClosing = incident.reporterId === userId && input.answer === MarkAnswer.NOT_THERE;

    if (!reporterClosing) {
      if (incident.latitude === null || incident.longitude === null) {
        return { ok: false, reason: "NOT_MARKABLE" } as const;
      }
      if (input.latitude === undefined || input.longitude === undefined) {
        return { ok: false, reason: "POSITION_REQUIRED" } as const;
      }
      const miles = milesBetween(input.latitude, input.longitude, incident.latitude, incident.longitude);
      if (miles > MARK_RADIUS_MILES) return { ok: false, reason: "TOO_FAR" } as const;
    }

    const existing = await tx.incidentMark.findUnique({
      where: { incidentId_userId: { incidentId, userId } },
      select: { answer: true },
    });

    // The same answer again changes nothing, its time included.
    if (existing?.answer === input.answer) {
      return { ok: true, summary: (await getMarkSummary(incidentId, userId, tx))! } as const;
    }

    // Stamp the answer after the lock, and strictly after every answer and
    // confirmation already on this report, so the stamps follow the order the
    // answers were applied in. A request stamped before it waited would
    // otherwise move lastConfirmedAt backward and bring excluded Not there
    // marks back, and a Not there in the same millisecond as a Still there
    // would be dropped by the "after the last confirmation" rule.
    const latest = await tx.incidentMark.aggregate({ where: { incidentId }, _max: { answeredAt: true } });
    const floor = [latest._max.answeredAt, incident.lastConfirmedAt]
      .filter((d): d is Date => d !== null)
      .reduce<Date | null>((max, d) => (max && max >= d ? max : d), null);
    let now = clock();
    if (floor && now <= floor) now = new Date(floor.getTime() + 1);

    await tx.incidentMark.upsert({
      where: { incidentId_userId: { incidentId, userId } },
      create: { incidentId, userId, answer: input.answer, answeredAt: now },
      update: { answer: input.answer, answeredAt: now },
    });

    if (input.answer === MarkAnswer.STILL_THERE) {
      const extended = new Date(now.getTime() + REPORT_TTL_MS);
      await tx.incident.update({
        where: { id: incidentId },
        data: {
          lastConfirmedAt: now,
          ttlExpiresAt:
            incident.ttlExpiresAt && incident.ttlExpiresAt > extended ? incident.ttlExpiresAt : extended,
        },
      });
    } else {
      let closeMessage: string | null = reporterClosing ? REPORTER_CLOSED_MESSAGE : null;

      if (!closeMessage) {
        const summary = (await getMarkSummary(incidentId, userId, tx))!;
        if (summary.notThere >= NOT_THERE_TO_RESOLVE) closeMessage = CROWD_CLOSED_MESSAGE;
      }

      if (closeMessage) {
        // Conditional on the report still being open, so a close can only
        // happen once and only one timeline entry is ever written for it.
        const { count } = await tx.incident.updateMany({
          where: { id: incidentId, status: { in: OPEN_STATUSES } },
          data: { status: IncidentStatus.RESOLVED, resolvedAt: now },
        });
        if (count === 1) {
          await tx.incidentUpdate.create({
            data: { incidentId, message: closeMessage, createdAt: now },
          });
        }
      }
    }

    return { ok: true, summary: (await getMarkSummary(incidentId, userId, tx))! } as const;
  });
}

/** Deletes the user's answer, if any. 404 only for an unknown incident. */
export async function unmarkIncident(userId: string, incidentId: string): Promise<MarkSummary | null> {
  return prisma.$transaction(async (tx) => {
    const exists = await tx.incident.findUnique({ where: { id: incidentId }, select: { id: true } });
    if (!exists) return null;

    // lastConfirmedAt and ttlExpiresAt stay: the confirmation did happen.
    await tx.incidentMark.deleteMany({ where: { incidentId, userId } });
    return getMarkSummary(incidentId, userId, tx);
  });
}
