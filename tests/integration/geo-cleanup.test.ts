import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The worker's retry of Redis removals a deletion recorded and could not
// finish: docs/specs/auth/github-oauth.md
const { removeGeoEntry } = vi.hoisted(() => ({ removeGeoEntry: vi.fn() }));

vi.mock("../../packages/redis/src/index.ts", () => ({ removeGeoEntry }));

describe("runGeoCleanupRound", () => {
  let prisma: any;
  let runGeoCleanupRound: () => Promise<{ removed: number; failed: number }>;

  const left = () =>
    prisma.geoCleanup.findMany({
      orderBy: { member: "asc" },
      select: { kind: true, member: true, attempts: true },
    });

  beforeAll(async () => {
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;

    prisma = (await import("@project/db")).prisma;
    ({ runGeoCleanupRound } = await import("../../apps/worker/src/geo-cleanup"));
  });

  beforeEach(async () => {
    removeGeoEntry.mockReset().mockResolvedValue(1);
    await prisma.geoCleanup.deleteMany();
    await prisma.geoCleanup.createMany({
      data: [
        { kind: "USER_LOCATION", member: "gone-user" },
        { kind: "INCIDENT", member: "gone-report" },
      ],
    });
  });

  it("removes each entry from Redis and deletes its record", async () => {
    const result = await runGeoCleanupRound();

    expect(result).toEqual({ removed: 2, failed: 0 });
    expect(removeGeoEntry).toHaveBeenCalledWith("USER_LOCATION", "gone-user");
    expect(removeGeoEntry).toHaveBeenCalledWith("INCIDENT", "gone-report");
    expect(await left()).toEqual([]);
  });

  it("keeps an entry Redis refuses, counts the attempt, and still clears the rest", async () => {
    removeGeoEntry.mockImplementation(async (kind: string) => {
      if (kind === "USER_LOCATION") throw new Error("redis down");
      return 1;
    });

    const result = await runGeoCleanupRound();

    expect(result).toEqual({ removed: 1, failed: 1 });
    expect(await left()).toEqual([{ kind: "USER_LOCATION", member: "gone-user", attempts: 1 }]);
  });

  it("finishes the entry on the round after Redis comes back", async () => {
    removeGeoEntry.mockRejectedValue(new Error("redis down"));
    await runGeoCleanupRound();
    await runGeoCleanupRound();
    expect((await left()).map((entry: any) => entry.attempts)).toEqual([2, 2]);

    removeGeoEntry.mockReset().mockResolvedValue(1);
    const result = await runGeoCleanupRound();

    expect(result).toEqual({ removed: 2, failed: 0 });
    expect(await left()).toEqual([]);
  });
});
