// Polling loop for public feeds: docs/specs/incidents/public-feed-ingestion.md
import type { Incident } from "@project/db";
import { log } from "@project/log";
import { upsertIncident, resolveMissing, resolveAgedOut } from "../incidents";
import { notifyNearbyUsers, type NearbyPushSummary } from "@project/nearby-push";
import { fetchNwsRecords } from "./nws";
import { fetch311Records, windowStart311 } from "./nyc311";
import type { IngestRecord } from "./types";

export const INGEST_INTERVAL_MS = 5 * 60_000;

// Saves the records and appends the ones that were new to `created`.
async function save(records: IngestRecord[], created: Incident[]) {
  let count = 0;
  for (const rec of records) {
    try {
      const result = await upsertIncident(rec);
      if (result.outcome === "created") {
        created.push(result.incident);
        count++;
      }
    } catch (err) {
      log.error({ err: String(err), externalId: rec.externalId }, "ingest: record failed to save — skipped");
    }
  }
  return count;
}

export interface IngestSources {
  nws: () => Promise<IngestRecord[]>;
  nyc311: () => Promise<IngestRecord[]>;
}

/** Receives the incidents a round created: docs/specs/alerts/nearby-incident-push.md */
export type NotifyCreated = (incidents: Incident[]) => Promise<NearbyPushSummary>;

export async function runIngestRound(
  sources: IngestSources = { nws: fetchNwsRecords, nyc311: fetch311Records },
  notify: NotifyCreated = notifyNearbyUsers,
  now: Date = new Date()
) {
  const createdThisRound: Incident[] = [];
  try {
    const records = await sources.nws();
    const created = await save(records, createdThisRound);
    const resolved = await resolveMissing("nws", records.map((r) => r.externalId));
    log.info({ source: "nws", fetched: records.length, created, resolved }, "ingest round done");
  } catch (err) {
    log.error({ err: String(err), source: "nws" }, "ingest round failed — will retry");
  }
  try {
    const records = await sources.nyc311();
    const created = await save(records, createdThisRound);
    log.info({ source: "nyc311", fetched: records.length, created }, "ingest round done");
  } catch (err) {
    log.error({ err: String(err), source: "nyc311" }, "ingest round failed — will retry");
  }
  // Outside the fetch's try: it needs only the clock and the database, so a
  // round whose 311 request failed still ages requests out.
  try {
    const agedOut = await resolveAgedOut("nyc311", windowStart311(now), now);
    if (agedOut > 0) log.info({ source: "nyc311", agedOut }, "311 incidents aged out");
  } catch (err) {
    log.error({ err: String(err), source: "nyc311" }, "311 age-out failed — will retry");
  }

  if (createdThisRound.length === 0) return;
  try {
    const summary = await notify(createdThisRound);
    log.info({ incidents: createdThisRound.length, ...summary }, "nearby push done");
  } catch (err) {
    // The incidents are saved; only their pushes are lost.
    log.error({ err: String(err) }, "nearby push failed — incidents kept");
  }
}

export function startIngestLoop() {
  const tick = async () => {
    await runIngestRound();
    setTimeout(tick, INGEST_INTERVAL_MS);
  };
  void tick();
}
