// The scheduled worker's execution: docs/specs/deploy.md
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];

vi.mock("../../apps/worker/src/ingest/run", () => ({
  runIngestRound: vi.fn(async () => void calls.push("ingest")),
}));
vi.mock("../../packages/nearby-push/src/index", () => ({
  runReportPushRound: vi.fn(async () => void calls.push("report-push")),
}));
vi.mock("../../apps/worker/src/summaries", () => ({
  runSummaryRound: vi.fn(async () => void calls.push("summary")),
}));
vi.mock("../../apps/worker/src/expiry", () => ({
  runExpiryRound: vi.fn(async () => void calls.push("expiry")),
}));
vi.mock("../../apps/worker/src/geo-cleanup", () => ({
  runGeoCleanupRound: vi.fn(async () => void calls.push("geo-cleanup")),
}));
vi.mock("../../apps/worker/src/sos-email", () => ({
  runSosEmailRound: vi.fn(async () => void calls.push("sos-email")),
}));

import { runSummaryRound } from "../../apps/worker/src/summaries";
import { ONCE_ROUNDS, runRounds, type Round } from "../../apps/worker/src/rounds";

const quiet = () => ({ error: vi.fn() });

const round = (name: string, run: () => Promise<unknown> = async () => void calls.push(name)): Round => ({
  name,
  run,
});

beforeEach(() => {
  calls.length = 0;
});

describe("ONCE_ROUNDS", () => {
  it("runs ingest, report push, summaries, expiry, geo cleanup and SOS email, in that order", async () => {
    const result = await runRounds(ONCE_ROUNDS, quiet());

    expect(calls).toEqual(["ingest", "report-push", "summary", "expiry", "geo-cleanup", "sos-email"]);
    expect(result.failed).toEqual([]);
  });

  it("still expires reports and sends SOS email when the summary round throws", async () => {
    vi.mocked(runSummaryRound).mockRejectedValueOnce(new Error("provider down"));
    const logger = quiet();

    const result = await runRounds(ONCE_ROUNDS, logger);

    expect(calls).toEqual(["ingest", "report-push", "expiry", "geo-cleanup", "sos-email"]);
    expect(result.failed).toEqual(["summary"]);
    expect(logger.error).toHaveBeenCalledWith(
      { round: "summary", err: "Error: provider down" },
      "worker round failed"
    );
  });
});

describe("runRounds", () => {
  it("reports every round that threw, and runs the ones after each", async () => {
    const result = await runRounds(
      [
        round("a", async () => {
          throw new Error("first");
        }),
        round("b"),
        round("c", async () => {
          throw "not an Error";
        }),
        round("d"),
      ],
      quiet()
    );

    expect(calls).toEqual(["b", "d"]);
    expect(result.failed).toEqual(["a", "c"]);
  });

  it("waits for each round before starting the next", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const run = runRounds(
      [
        round("slow", async () => {
          await gate;
          calls.push("slow");
        }),
        round("next"),
      ],
      quiet()
    );

    await Promise.resolve();
    expect(calls).toEqual([]);
    release();
    await run;
    expect(calls).toEqual(["slow", "next"]);
  });

  it("reports nothing when every round succeeds", async () => {
    const logger = quiet();
    expect(await runRounds([round("a"), round("b")], logger)).toEqual({ failed: [] });
    expect(logger.error).not.toHaveBeenCalled();
  });
});
