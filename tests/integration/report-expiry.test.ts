import { beforeAll, beforeEach, describe, expect, it } from "vitest";

// The worker's expiry pass: docs/specs/incidents/still-there.md
const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const NOW = new Date("2026-12-09T18:00:00.000Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);

describe("runExpiryRound", () => {
  let prisma: any;
  let runExpiryRound: (now?: Date) => Promise<{ expired: number }>;

  const make = (data: Record<string, unknown>) =>
    prisma.incident.create({
      data: { title: "Report", severity: "LOW", latitude: 40.7, longitude: -74.0, ...data },
    });
  const reload = (id: string) => prisma.incident.findUniqueOrThrow({ where: { id } });
  const messagesOf = async (id: string) =>
    (await prisma.incidentUpdate.findMany({ where: { incidentId: id } })).map((u: any) => u.message);

  beforeAll(async () => {
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;

    prisma = (await import("@project/db")).prisma;
    ({ runExpiryRound } = await import("../../apps/worker/src/expiry"));
  });

  beforeEach(async () => {
    await prisma.incident.deleteMany();
  });

  it("expires a resident report filed 2 h 1 min ago that nobody confirmed", async () => {
    const filed = ago(2 * HOUR + MINUTE);
    const incident = await make({
      source: "USER_REPORT",
      createdAt: filed,
      ttlExpiresAt: new Date(filed.getTime() + 2 * HOUR),
    });

    await expect(runExpiryRound(NOW)).resolves.toEqual({ expired: 1 });

    expect((await reload(incident.id)).status).toBe("EXPIRED");
    expect(await messagesOf(incident.id)).toEqual(["Expired: no one confirmed it in 2 hours."]);
  });

  it("leaves a report filed 3 h ago but confirmed 1 h ago", async () => {
    const confirmed = ago(HOUR);
    const incident = await make({
      source: "USER_REPORT",
      createdAt: ago(3 * HOUR),
      lastConfirmedAt: confirmed,
      ttlExpiresAt: new Date(confirmed.getTime() + 2 * HOUR),
    });

    await expect(runExpiryRound(NOW)).resolves.toEqual({ expired: 0 });

    expect((await reload(incident.id)).status).toBe("ACTIVE");
    expect(await messagesOf(incident.id)).toEqual([]);
  });

  it("never expires an official incident, even with a passed expiry time", async () => {
    // The expiry time is in the past on purpose: only the source keeps it open.
    const incident = await make({ source: "NWS", createdAt: ago(3 * HOUR), ttlExpiresAt: ago(HOUR) });

    await runExpiryRound(NOW);

    expect((await reload(incident.id)).status).toBe("ACTIVE");
  });

  it("leaves a report that is already closed", async () => {
    const incident = await make({ source: "USER_REPORT", status: "RESOLVED", ttlExpiresAt: ago(HOUR) });

    await runExpiryRound(NOW);

    expect((await reload(incident.id)).status).toBe("RESOLVED");
    expect(await messagesOf(incident.id)).toEqual([]);
  });

  it("expires a resident report with no expiry time once it is two hours old", async () => {
    // Filed by the previous web revision during a deploy, after the backfill ran.
    const old = await make({ source: "USER_REPORT", createdAt: ago(2 * HOUR + MINUTE), ttlExpiresAt: null });
    const fresh = await make({ source: "USER_REPORT", createdAt: ago(HOUR), ttlExpiresAt: null });

    await expect(runExpiryRound(NOW)).resolves.toEqual({ expired: 1 });

    expect((await reload(old.id)).status).toBe("EXPIRED");
    expect(await messagesOf(old.id)).toEqual(["Expired: no one confirmed it in 2 hours."]);
    expect((await reload(fresh.id)).status).toBe("ACTIVE");
  });

  it("clears a backlog larger than one batch in a single round", async () => {
    await prisma.incident.createMany({
      data: Array.from({ length: 101 }, (_, i) => ({
        title: `Report ${i}`,
        severity: "LOW",
        latitude: 40.7,
        longitude: -74.0,
        source: "USER_REPORT",
        createdAt: ago(3 * HOUR),
        ttlExpiresAt: ago(HOUR),
      })),
    });

    await expect(runExpiryRound(NOW)).resolves.toEqual({ expired: 101 });
    expect(await prisma.incident.count({ where: { status: "ACTIVE" } })).toBe(0);
  });

  it("writes one timeline entry when run twice", async () => {
    const incident = await make({ source: "USER_REPORT", createdAt: ago(3 * HOUR), ttlExpiresAt: ago(HOUR) });

    await runExpiryRound(NOW);
    await runExpiryRound(NOW);

    expect(await messagesOf(incident.id)).toHaveLength(1);
  });
});
