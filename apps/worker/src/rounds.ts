// The rounds one scheduled execution runs, and the runner that keeps them
// apart. Behavior: docs/specs/deploy.md, docs/adr/0018-worker-on-a-schedule.md
import { log } from "@project/log";
import { runReportPushRound } from "@project/nearby-push";
import { runIngestRound } from "./ingest/run";
import { runSummaryRound } from "./summaries";
import { runExpiryRound } from "./expiry";
import { runGeoCleanupRound } from "./geo-cleanup";
import { runSosEmailRound } from "./sos-email";

export type Round = { name: string; run: () => Promise<unknown> };

type RoundLogger = { error: (fields: Record<string, unknown>, msg: string) => void };

// Order is the contract. Ingest first, so summaries pick up what this
// execution wrote. The resident-report push backstop next, ahead of the slow
// summary calls (ADR-0022). Expiry, then the Redis geo cleanup a deletion
// left behind (github-oauth.md), before SOS email. Email goes last, so a slow mail
// server cannot delay the rest. Each run is wrapped in an arrow so none of
// them receives the runner's arguments in place of its own defaults.
export const ONCE_ROUNDS: readonly Round[] = [
  { name: "ingest", run: () => runIngestRound() },
  { name: "report-push", run: () => runReportPushRound() },
  { name: "summary", run: () => runSummaryRound() },
  { name: "expiry", run: () => runExpiryRound() },
  { name: "geo-cleanup", run: () => runGeoCleanupRound() },
  { name: "sos-email", run: () => runSosEmailRound() },
];

/**
 * Runs every round in order, even when an earlier one throws, so a summary
 * provider outage cannot stop reports from expiring. Returns the names of
 * the rounds that threw. The caller turns a non-empty list into a non-zero
 * exit, so the execution shows as Failed.
 */
export async function runRounds(
  rounds: readonly Round[],
  logger: RoundLogger = log
): Promise<{ failed: string[] }> {
  const failed: string[] = [];
  for (const round of rounds) {
    try {
      await round.run();
    } catch (err) {
      failed.push(round.name);
      logger.error({ round: round.name, err: String(err) }, "worker round failed");
    }
  }
  return { failed };
}
