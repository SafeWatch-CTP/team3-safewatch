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

// The interactive-transaction client and the root client share these models.
type Db = Pick<PrismaClient, "incident" | "incidentMark">;

export async function getMarkSummary(
  incidentId: string,
  userId: string,
  db: Db = prisma,
): Promise<MarkSummary | null> {
  const incident = await db.incident.findUnique({
    where: { id: incidentId },
    select: { status: true, lastConfirmedAt: true },
  });
  if (!incident) return null;

  // Sequential on purpose: queries on one interactive transaction run one at a time anyway.
  const stillThere = await db.incidentMark.count({
    where: { incidentId, answer: MarkAnswer.STILL_THERE },
  });
  const notThere = await db.incidentMark.count({
    where: {
      incidentId,
      answer: MarkAnswer.NOT_THERE,
      ...(incident.lastConfirmedAt ? { answeredAt: { gt: incident.lastConfirmedAt } } : {}),
    },
  });
  const mine = await db.incidentMark.findUnique({
    where: { incidentId_userId: { incidentId, userId } },
    select: { answer: true },
  });

  return {
    status: incident.status,
    stillThere,
    notThere,
    lastConfirmedAt: incident.lastConfirmedAt,
    yourAnswer: mine?.answer ?? null,
  };
}

export async function markIncident(
  userId: string,
  incidentId: string,
  input: MarkIncidentInput,
  now: Date = new Date(),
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
      },
    });

    // Official incidents are opened and closed by their sources.
    if (incident.source !== USER_REPORT_SOURCE) return { ok: false, reason: "NOT_MARKABLE" } as const;
    if (!OPEN_STATUSES.includes(incident.status)) return { ok: false, reason: "CLOSED" } as const;

    // The reporter has already seen it and has often left by the time it
    // clears, so their own Not there skips the radius. Nothing else does.
    const reporterClosing = incident.reporterId === userId && input.answer === MarkAnswer.NOT_THERE;

    if (!reporterClosing) {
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
