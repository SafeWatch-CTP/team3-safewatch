// Expiry pass: closes resident reports nobody has confirmed in time.
// Behavior: docs/specs/incidents/still-there.md
//
// The web side sets ttlExpiresAt (on filing, and on each Still there); this
// pass only compares it with now, so the TTL itself never needs to be known
// here and the worker stays clear of packages/domain (ADR-0009).
import { prisma, IncidentStatus } from "@project/db";
import { log } from "@project/log";

export const EXPIRY_INTERVAL_MS = 5 * 60_000;
const BATCH_SIZE = 100;

// Mirrors USER_REPORT_SOURCE in packages/domain, which the worker can't import.
// Official incidents carry other sources and are never expired here.
const USER_REPORT_SOURCE = "USER_REPORT";
const OPEN_STATUSES: IncidentStatus[] = [IncidentStatus.ACTIVE, IncidentStatus.INVESTIGATING];

const HOUR_MS = 60 * 60 * 1000;

// The window is read back from the row (expiry minus the later of filing and
// the last confirmation), so the message stays true if the TTL is retuned.
function expiredMessage(row: { createdAt: Date; lastConfirmedAt: Date | null; ttlExpiresAt: Date }) {
  const from = row.lastConfirmedAt && row.lastConfirmedAt > row.createdAt ? row.lastConfirmedAt : row.createdAt;
  const hours = Math.max(1, Math.round((row.ttlExpiresAt.getTime() - from.getTime()) / HOUR_MS));
  return `Expired: no one confirmed it in ${hours} ${hours === 1 ? "hour" : "hours"}.`;
}

export async function runExpiryRound(now: Date = new Date()): Promise<{ expired: number }> {
  const due = await prisma.incident.findMany({
    where: {
      source: USER_REPORT_SOURCE,
      status: { in: OPEN_STATUSES },
      ttlExpiresAt: { lte: now },
    },
    select: { id: true, createdAt: true, lastConfirmedAt: true, ttlExpiresAt: true },
    orderBy: { ttlExpiresAt: "asc" },
    take: BATCH_SIZE,
  });

  let expired = 0;
  for (const row of due) {
    await prisma.$transaction(async (tx) => {
      // Re-checked in the update: a Still there or a third Not there may have
      // landed since the read above, and either one wins over expiry.
      const { count } = await tx.incident.updateMany({
        where: { id: row.id, status: { in: OPEN_STATUSES }, ttlExpiresAt: { lte: now } },
        data: { status: IncidentStatus.EXPIRED },
      });
      if (count === 1) {
        await tx.incidentUpdate.create({
          data: { incidentId: row.id, message: expiredMessage({ ...row, ttlExpiresAt: row.ttlExpiresAt! }), createdAt: now },
        });
        expired++;
      }
    });
  }

  if (expired > 0) log.info({ expired }, "expiry round done");
  return { expired };
}

export function startExpiryLoop() {
  const tick = async () => {
    // Scheduled in finally, like the summary loop: a failed round (a lost
    // database, say) is logged and the loop keeps running.
    try {
      await runExpiryRound();
    } catch (err) {
      log.error({ err: String(err) }, "expiry round failed - will retry");
    } finally {
      setTimeout(tick, EXPIRY_INTERVAL_MS);
    }
  };
  void tick();
}
