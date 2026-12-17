// Geo cleanup pass: retries the Redis removals a deletion recorded and could
// not finish. Behavior: docs/specs/auth/github-oauth.md
//
// The web request writes a GeoCleanup row in the transaction that deletes
// what it points at, and deletes the row once Redis confirms the removal.
// Whatever is left failed there; this pass retries it, and stays clear of
// packages/domain (ADR-0009).
import { prisma } from "@project/db";
import { log } from "@project/log";
import { removeGeoEntry } from "@project/redis";

export const GEO_CLEANUP_INTERVAL_MS = 60_000;
const BATCH_SIZE = 100;

// One bounded batch per round, oldest first. Not looped until empty like the
// expiry pass: a row that fails stays, so looping would retry it at once.
export async function runGeoCleanupRound(): Promise<{ removed: number; failed: number }> {
  const due = await prisma.geoCleanup.findMany({
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: BATCH_SIZE,
  });

  let removed = 0;
  let failed = 0;
  for (const entry of due) {
    try {
      await removeGeoEntry(entry.kind, entry.member);
    } catch (err) {
      failed++;
      // updateMany, not update: the request may have finished it meanwhile.
      await prisma.geoCleanup.updateMany({
        where: { id: entry.id },
        data: { attempts: { increment: 1 } },
      });
      log.warn({ kind: entry.kind, attempts: entry.attempts + 1, err: String(err) }, "geo cleanup: removal failed - will retry");
      continue;
    }
    await prisma.geoCleanup.deleteMany({ where: { id: entry.id } });
    removed++;
  }

  if (removed > 0) log.info({ removed }, "geo cleanup round done");
  return { removed, failed };
}

export function startGeoCleanupLoop() {
  const tick = async () => {
    // Scheduled in finally, like the expiry loop: a failed round (a lost
    // database, say) is logged and the loop keeps running.
    try {
      await runGeoCleanupRound();
    } catch (err) {
      log.error({ err: String(err) }, "geo cleanup round failed - will retry");
    } finally {
      setTimeout(tick, GEO_CLEANUP_INTERVAL_MS);
    }
  };
  void tick();
}
