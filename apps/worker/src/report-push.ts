// The resident-report push backstop in `pnpm dev`: docs/specs/alerts/nearby-incident-push.md
// Production runs the same round once per scheduled execution (rounds.ts).
import { log } from "@project/log";
import { runReportPushRound } from "@project/nearby-push";

export const REPORT_PUSH_INTERVAL_MS = 60_000;

export function startReportPushLoop() {
  const tick = async () => {
    // Scheduled in finally, like the expiry loop: a failed round is logged
    // and the loop keeps running.
    try {
      await runReportPushRound();
    } catch (err) {
      log.error({ err: String(err) }, "report push round failed - will retry");
    } finally {
      setTimeout(tick, REPORT_PUSH_INTERVAL_MS);
    }
  };
  void tick();
}
