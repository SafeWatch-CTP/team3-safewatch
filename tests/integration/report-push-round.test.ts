import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Upstash has no local stand-in (ADR-0012). Saved locations come in through
// the matcher's `locate` dependency instead.
vi.mock("../../packages/redis/src/index", () => ({
  indexIncident: vi.fn(async () => {}),
  removeIncident: vi.fn(async () => {}),
  getUserLocations: vi.fn(async () => {
    throw new Error("tests pass locations through deps.locate");
  }),
}));

// The backstop sweep for resident-report pushes: docs/specs/alerts/nearby-incident-push.md
describe("resident-report push sweep (runReportPushRound)", () => {
  let prisma: any;
  let runReportPushRound: any;
  let notifyAboutReport: any;

  const NOW = new Date("2026-12-12T12:00:00Z");
  const ago = (ms: number) => new Date(NOW.getTime() - ms);
  const MIN = 60_000;

  const SCENE = { latitude: 40.7, longitude: -74.0 };
  const NEAR = { latitude: 40.6956, longitude: -74.0 }; // 1,600 ft south
  const NEXT_DOOR = { latitude: 40.7005, longitude: -74.0 };

  const locations = new Map<string, { latitude: number; longitude: number }>();
  const send = vi.fn();
  const deps = {
    enabled: () => true,
    locate: vi.fn(async (userIds: string[]) => new Map([...locations].filter(([userId]) => userIds.includes(userId)))),
    send,
  };
  const sweep = () => runReportPushRound(NOW, deps);

  const user = async (id: string, where: { latitude: number; longitude: number }) => {
    await prisma.user.upsert({ where: { id }, create: { id, email: `${id}@safewatch.test` }, update: {} });
    locations.set(id, where);
    await prisma.pushSubscription.create({
      data: { userId: id, endpoint: `https://push.test/${id}`, p256dh: `p256dh-${id}`, auth: `auth-${id}` },
    });
  };
  const fileReport = (createdAt: Date, data: Record<string, unknown> = {}) =>
    prisma.incident.create({
      data: {
        title: "Downed tree",
        severity: "MEDIUM",
        source: "USER_REPORT",
        reporterId: "reporter",
        createdAt,
        ...SCENE,
        ...data,
      },
    });
  const endpointsSentTo = () => send.mock.calls.map(([target]) => target.endpoint).sort();

  beforeAll(async () => {
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;
    prisma = (await import("@project/db")).prisma;
    ({ runReportPushRound, notifyAboutReport } = await import("../../packages/nearby-push/src/report"));
  });

  beforeEach(async () => {
    await prisma.alertLog.deleteMany();
    await prisma.alert.deleteMany();
    await prisma.pushSubscription.deleteMany();
    await prisma.incident.deleteMany();
    await prisma.user.deleteMany();
    await prisma.user.create({ data: { id: "reporter", email: "reporter@safewatch.test" } });
    locations.clear();
    deps.locate.mockClear();
    send.mockReset();
    send.mockResolvedValue({ ok: true });
  });

  it("pushes a report whose immediate send never ran, never to the reporter", async () => {
    await user("reporter", NEXT_DOOR);
    await user("near", NEAR);
    const report = await fileReport(ago(4 * MIN));

    const summary = await sweep();

    expect(endpointsSentTo()).toEqual(["https://push.test/near"]);
    expect(send.mock.calls[0][1]).toMatchObject({
      title: "Community report",
      body: "Downed tree approximately 1,600 ft. north of your location",
    });
    expect(summary).toEqual({ reports: 1, matched: 1, sent: 1, failed: 0 });
    const logs = await prisma.alertLog.findMany({ include: { alert: true } });
    expect(logs.map((log: any) => [log.userId, log.status, log.alert.incidentId])).toEqual([["near", "SENT", report.id]]);
  });

  it("sends nothing for a report the immediate send already reached", async () => {
    await user("near", NEAR);
    const report = await fileReport(ago(4 * MIN));

    await notifyAboutReport(report.id, deps);
    await sweep();

    expect(send).toHaveBeenCalledTimes(1);
    expect(await prisma.alert.count()).toBe(1);
  });

  it("sends nothing the second time two sweeps see the same report", async () => {
    await user("near", NEAR);
    await fileReport(ago(4 * MIN));

    await sweep();
    await sweep();

    expect(send).toHaveBeenCalledTimes(1);
    expect(await prisma.alertLog.count()).toBe(1);
  });

  it("leaves a report alone for its first 2 minutes", async () => {
    await user("near", NEAR);
    await fileReport(ago(2 * MIN - 1000));

    expect(await sweep()).toMatchObject({ reports: 0 });
    expect(send).not.toHaveBeenCalled();

    await fileReport(ago(2 * MIN), { title: "Exactly two minutes" });
    expect(await sweep()).toMatchObject({ reports: 1, sent: 1 });
  });

  it("stops at 15 minutes", async () => {
    await user("near", NEAR);
    await fileReport(ago(15 * MIN + 1000));

    expect(await sweep()).toMatchObject({ reports: 0 });
    expect(send).not.toHaveBeenCalled();

    // Just inside: the age is checked again at delivery, a few ms after `now`.
    await fileReport(ago(15 * MIN - 1000), { title: "Just inside fifteen minutes" });
    expect(await sweep()).toMatchObject({ reports: 1, sent: 1 });
  });

  it("skips closed reports and official incidents", async () => {
    await user("near", NEAR);
    await fileReport(ago(4 * MIN), { status: "RESOLVED" });
    await fileReport(ago(4 * MIN), { status: "EXPIRED" });
    await fileReport(ago(4 * MIN), { source: "nyc311", reporterId: null });

    expect(await sweep()).toMatchObject({ reports: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it("reads nothing when push isn't configured", async () => {
    await user("near", NEAR);
    await fileReport(ago(4 * MIN));
    const read = vi.spyOn(prisma.incident, "findMany");

    try {
      const summary = await runReportPushRound(NOW, { ...deps, enabled: () => false });
      expect(summary).toEqual({ reports: 0, matched: 0, sent: 0, failed: 0 });
      expect(read).not.toHaveBeenCalled();
    } finally {
      read.mockRestore();
    }
    expect(send).not.toHaveBeenCalled();
  });

  it("skips a report that closed while an earlier report was sending", async () => {
    await user("near", NEAR);
    await fileReport(ago(6 * MIN), { title: "First" });
    const second = await fileReport(ago(4 * MIN), { title: "Second" });
    send.mockImplementationOnce(async () => {
      await prisma.incident.update({ where: { id: second.id }, data: { status: "RESOLVED" } });
      return { ok: true };
    });

    await sweep();

    expect(send.mock.calls.map(([, payload]) => payload.body)).toEqual([
      "First approximately 1,600 ft. north of your location",
    ]);
    expect(await prisma.alert.count({ where: { incidentId: second.id } })).toBe(0);
  });

  it("skips a report that aged past 15 minutes while an earlier report was sending", async () => {
    await user("near", NEAR);
    await fileReport(ago(14 * MIN + 30_000), { title: "First" });
    await fileReport(ago(14 * MIN), { title: "Second" });
    let clock = Date.now();
    const now = vi.spyOn(Date, "now").mockImplementation(() => clock);
    send.mockImplementationOnce(async () => {
      clock += 2 * MIN; // a slow delivery: Second is now 16 minutes old
      return { ok: true };
    });

    try {
      await sweep();
    } finally {
      now.mockRestore();
    }

    expect(send.mock.calls.map(([, payload]) => payload.body)).toEqual([
      "First approximately 1,600 ft. north of your location",
    ]);
  });

  it("moves on to the next report when one fails as a whole", async () => {
    await user("near", NEAR);
    await fileReport(ago(6 * MIN), { title: "First" });
    await fileReport(ago(4 * MIN), { title: "Second" });
    deps.locate.mockRejectedValueOnce(new Error("Upstash unreachable"));

    const summary = await sweep();

    expect(summary).toMatchObject({ reports: 2, sent: 1 });
    expect(send.mock.calls.map(([, payload]) => payload.body)).toEqual([
      "Second approximately 1,600 ft. north of your location",
    ]);
  });
});
