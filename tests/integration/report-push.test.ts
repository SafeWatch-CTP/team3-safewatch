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

// A resident's report pushed to users nearby: docs/specs/alerts/nearby-incident-push.md
describe("push for a resident's report (notifyAboutReport)", () => {
  let prisma: any;
  let notifyAboutReport: any;
  let bearingDegrees: any;
  let compassPoint: any;
  let roundedFeet: any;

  // 0.0044° of latitude is 1,606 ft; 0.015° is 1.04 mi.
  const SCENE = { latitude: 40.7, longitude: -74.0 };
  const SOUTH_OF_SCENE = { latitude: 40.6956, longitude: -74.0 }; // the report is 1,600 ft north of here
  const FAR = { latitude: 40.715, longitude: -74.0 };
  const NEXT_DOOR = { latitude: 40.7005, longitude: -74.0 };

  const locations = new Map<string, { latitude: number; longitude: number }>();
  const send = vi.fn();
  const deps = {
    enabled: () => true,
    locate: async (userIds: string[]) => new Map([...locations].filter(([userId]) => userIds.includes(userId))),
    send,
  };
  const handle = (incidentId: string) => notifyAboutReport(incidentId, deps);

  const user = async (id: string, where?: { latitude: number; longitude: number }) => {
    await prisma.user.upsert({ where: { id }, create: { id, email: `${id}@safewatch.test` }, update: {} });
    if (where) locations.set(id, where);
    await prisma.pushSubscription.create({
      data: { userId: id, endpoint: `https://push.test/${id}`, p256dh: `p256dh-${id}`, auth: `auth-${id}` },
    });
  };
  const fileReport = (data: Record<string, unknown> = {}) =>
    prisma.incident.create({
      data: {
        title: "Downed tree",
        severity: "MEDIUM",
        source: "USER_REPORT",
        reporterId: "reporter",
        ...SCENE,
        ...data,
      },
    });
  const endpointsSentTo = () => send.mock.calls.map(([target]) => target.endpoint).sort();

  beforeAll(async () => {
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;
    prisma = (await import("@project/db")).prisma;
    ({ notifyAboutReport } = await import("../../packages/nearby-push/src/report"));
    ({ bearingDegrees, compassPoint, roundedFeet } = await import("../../packages/nearby-push/src/matcher"));
  });

  beforeEach(async () => {
    await prisma.alertLog.deleteMany();
    await prisma.alert.deleteMany();
    await prisma.pushSubscription.deleteMany();
    await prisma.incident.deleteMany();
    await prisma.user.deleteMany();
    // The reporter exists, unsubscribed, unless a case subscribes them.
    await prisma.user.create({ data: { id: "reporter", email: "reporter@safewatch.test" } });
    locations.clear();
    send.mockReset();
    send.mockResolvedValue({ ok: true });
  });

  it("pushes to a subscribed user nearby, never to one far away or to the reporter", async () => {
    await user("reporter", NEXT_DOOR); // subscribed and 0.03 mi from their own report
    await user("near", SOUTH_OF_SCENE);
    await user("far", FAR);
    const report = await fileReport();

    await handle(report.id);

    expect(endpointsSentTo()).toEqual(["https://push.test/near"]);
    expect(send.mock.calls[0][1]).toEqual({
      title: "Community report",
      body: "Downed tree approximately 1,600 ft. north of your location",
      url: `/incident_feed/${report.id}`,
      tag: `incident-${report.id}`,
    });

    const alerts = await prisma.alert.findMany({ include: { logs: true } });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      title: "Community report",
      body: "Downed tree approximately 1,600 ft. north of your location",
      severity: "WARNING",
      audience: "GEOFENCED_ZONE",
      incidentId: report.id,
    });
    expect(alerts[0].logs.map((log: any) => [log.userId, log.status])).toEqual([["near", "SENT"]]);
  });

  it("sends nothing and writes nothing when the same report is passed twice", async () => {
    await user("near", SOUTH_OF_SCENE);
    const report = await fileReport();

    await handle(report.id);
    await handle(report.id);

    expect(send).toHaveBeenCalledTimes(1);
    expect(await prisma.alert.count()).toBe(1);
    expect(await prisma.alertLog.count()).toBe(1);
  });

  it("sends nothing for a report already closed when it runs", async () => {
    await user("near", SOUTH_OF_SCENE);
    const resolved = await fileReport({ status: "RESOLVED" });
    const expired = await fileReport({ status: "EXPIRED" });

    await handle(resolved.id);
    await handle(expired.id);

    expect(send).not.toHaveBeenCalled();
    expect(await prisma.alert.count()).toBe(0);
  });

  it("sends nothing for an incident that isn't a resident report, or an unknown id", async () => {
    await user("near", SOUTH_OF_SCENE);
    const official = await fileReport({ source: "nyc311", reporterId: null });

    await handle(official.id);
    await handle("no-such-incident");

    expect(send).not.toHaveBeenCalled();
    expect(await prisma.alert.count()).toBe(0);
  });

  it("says 'within 100 ft.' with no direction under 50 ft", async () => {
    await user("here", SCENE);
    const report = await fileReport();

    await handle(report.id);

    expect(send.mock.calls[0][1].body).toBe("Downed tree within 100 ft. of your location");
  });

  it("reads nothing and sends nothing when push isn't configured", async () => {
    await user("near", SOUTH_OF_SCENE);
    const report = await fileReport();
    const read = vi.spyOn(prisma.incident, "findUnique");

    try {
      await notifyAboutReport(report.id, { ...deps, enabled: () => false });
      expect(read).not.toHaveBeenCalled();
    } finally {
      read.mockRestore();
    }
    expect(send).not.toHaveBeenCalled();
    expect(await prisma.alert.count()).toBe(0);
  });

  it("still pushes a report whose reporter account is gone", async () => {
    await user("near", SOUTH_OF_SCENE);
    const report = await fileReport({ reporterId: null });

    await handle(report.id);

    expect(endpointsSentTo()).toEqual(["https://push.test/near"]);
  });

  describe("wording", () => {
    it("rounds feet to the nearest 100", () => {
      expect(roundedFeet(249 / 3.28084)).toBe(200);
      expect(roundedFeet(251 / 3.28084)).toBe(300);
      expect(roundedFeet(1609.34)).toBe(5300); // the 1-mile boundary
      expect(roundedFeet(49 / 3.28084)).toBe(0);
    });

    it("splits the compass into 8 points of 45°", () => {
      expect(compassPoint(0)).toBe("north");
      expect(compassPoint(22)).toBe("north");
      expect(compassPoint(23)).toBe("northeast");
      expect(compassPoint(90)).toBe("east");
      expect(compassPoint(180)).toBe("south");
      expect(compassPoint(247)).toBe("southwest");
      expect(compassPoint(337)).toBe("northwest");
      expect(compassPoint(338)).toBe("north");
      expect(compassPoint(359.9)).toBe("north");
    });

    it("measures the bearing from the user toward the report", () => {
      const from = SCENE;
      expect(compassPoint(bearingDegrees(from, { latitude: 40.71, longitude: -74.0 }))).toBe("north");
      expect(compassPoint(bearingDegrees(from, { latitude: 40.7, longitude: -73.99 }))).toBe("east");
      expect(compassPoint(bearingDegrees(from, { latitude: 40.69, longitude: -74.0 }))).toBe("south");
      expect(compassPoint(bearingDegrees(from, { latitude: 40.7, longitude: -74.01 }))).toBe("west");
      // A degree of longitude is shorter than one of latitude here, so equal
      // steps in each still lean north of 45°: northeast all the same.
      expect(compassPoint(bearingDegrees(from, { latitude: 40.71, longitude: -73.99 }))).toBe("northeast");
    });
  });
});
