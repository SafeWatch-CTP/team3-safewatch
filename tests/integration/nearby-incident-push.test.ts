import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Upstash has no local stand-in (ADR-0012). Saved locations come in through
// the matcher's `locate` dependency instead; these only keep ingest quiet.
vi.mock("../../packages/redis/src/index", () => ({
  indexIncident: vi.fn(async () => {}),
  removeIncident: vi.fn(async () => {}),
  getUserLocations: vi.fn(async () => {
    throw new Error("tests pass locations through deps.locate");
  }),
}));

// Nearby-incident push: docs/specs/alerts/nearby-incident-push.md
describe("nearby incident push", () => {
  let prisma: any;
  let runIngestRound: any;
  let notifyNearbyUsers: any;
  let matchNearby: any;
  let formatMiles: any;
  let NEARBY_PUSH_RADIUS_METERS: number;
  let DELIVERY_CONCURRENCY: number;

  // The incident sits here; 0.013° of latitude north is 0.9 mi, 0.015° is 1.04 mi.
  const SCENE = { latitude: 40.7, longitude: -74.0 };
  const INSIDE = { latitude: 40.713, longitude: -74.0 };
  const OUTSIDE = { latitude: 40.715, longitude: -74.0 };
  const NEXT_DOOR = { latitude: 40.7005, longitude: -74.0 };

  const locations = new Map<string, { latitude: number; longitude: number }>();
  const send = vi.fn();
  const deps = {
    enabled: () => true,
    locate: async (userIds: string[]) =>
      new Map([...locations].filter(([userId]) => userIds.includes(userId))),
    send,
  };
  const notify = (incidents: unknown[]) => notifyNearbyUsers(incidents, deps);

  const record = (id: string, extra: Record<string, unknown> = {}) => ({
    externalId: `nyc311:${id}`,
    source: "nyc311" as const,
    title: "Structure fire",
    category: "FIRE",
    severity: "HIGH",
    status: "ACTIVE",
    ...SCENE,
    createdAt: new Date("2026-12-07T12:00:00Z"),
    ...extra,
  });
  const round = (records: unknown[]) => runIngestRound({ nws: async () => [], nyc311: async () => records }, notify);

  const user = async (id: string, where?: { latitude: number; longitude: number }, browsers = 1) => {
    await prisma.user.create({ data: { id, email: `${id}@safewatch.test` } });
    if (where) locations.set(id, where);
    for (let n = 1; n <= browsers; n++) {
      await prisma.pushSubscription.create({
        data: { userId: id, endpoint: `https://push.test/${id}/${n}`, p256dh: `p256dh-${id}`, auth: `auth-${id}` },
      });
    }
  };
  const endpointsSentTo = () => send.mock.calls.map(([target]) => target.endpoint).sort();

  beforeAll(async () => {
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;
    prisma = (await import("@project/db")).prisma;
    ({ runIngestRound } = await import("../../apps/worker/src/ingest/run"));
    ({ notifyNearbyUsers, matchNearby, formatMiles, NEARBY_PUSH_RADIUS_METERS, DELIVERY_CONCURRENCY } = await import(
      "../../packages/nearby-push/src/matcher"
    ));
  });

  beforeEach(async () => {
    await prisma.alertLog.deleteMany();
    await prisma.alert.deleteMany();
    await prisma.pushSubscription.deleteMany();
    await prisma.incident.deleteMany();
    await prisma.user.deleteMany();
    locations.clear();
    send.mockReset();
    send.mockResolvedValue({ ok: true });
  });

  it("pushes a new incident to every browser of a subscribed user inside the radius, and records it", async () => {
    await user("near", INSIDE, 2);

    await round([record("1")]);

    const incident = await prisma.incident.findUniqueOrThrow({ where: { externalId: "nyc311:1" } });
    expect(endpointsSentTo()).toEqual(["https://push.test/near/1", "https://push.test/near/2"]);
    expect(send.mock.calls[0][1]).toEqual({
      title: "Structure fire",
      body: "High severity · 0.9 mi from your saved location",
      url: `/incident_feed/${incident.id}`,
      tag: `incident-${incident.id}`,
    });

    const alerts = await prisma.alert.findMany({ include: { logs: true } });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      title: "Structure fire",
      body: "High severity · 0.9 mi from your saved location",
      severity: "CRITICAL",
      audience: "GEOFENCED_ZONE",
      incidentId: incident.id,
    });
    expect(alerts[0].logs).toHaveLength(1);
    expect(alerts[0].logs[0]).toMatchObject({ userId: "near", channel: "PUSH", status: "SENT", failureReason: null });
  });

  it("skips users outside the radius, with no saved location, or with no subscription", async () => {
    await user("near", INSIDE);
    await user("far", OUTSIDE);
    await user("nowhere"); // subscribed, never saved a location
    await prisma.user.create({ data: { id: "unsubscribed", email: "unsubscribed@safewatch.test" } });
    locations.set("unsubscribed", NEXT_DOOR);

    await round([record("2")]);

    expect(endpointsSentTo()).toEqual(["https://push.test/near/1"]);
    const logs = await prisma.alertLog.findMany();
    expect(logs.map((log: any) => log.userId)).toEqual(["near"]);
  });

  it("never pushes for an update to an incident it already has", async () => {
    await round([record("3")]); // created while nobody is subscribed
    await user("near", NEXT_DOOR);

    await round([record("3", { status: "INVESTIGATING", title: "Structure fire — units on scene" })]);

    expect(send).not.toHaveBeenCalled();
    expect(await prisma.alert.count()).toBe(0);
  });

  it("pushes each new incident once, however many rounds see it", async () => {
    await user("near", NEXT_DOOR);

    await round([record("4")]);
    await round([record("4")]);

    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][1].body).toBe("High severity · under 0.1 mi from your saved location");
  });

  it("does not push an incident that is already resolved when first seen", async () => {
    await user("near", NEXT_DOOR);

    await round([record("5", { status: "RESOLVED" })]);

    expect(send).not.toHaveBeenCalled();
    expect(await prisma.incident.count()).toBe(1);
  });

  it("deletes an expired subscription and keeps the log SENT when another browser took the push", async () => {
    await user("near", INSIDE, 2);
    send.mockImplementation(async (target: any) =>
      target.endpoint.endsWith("/1") ? { ok: false, gone: true, reason: "Push service answered 410." } : { ok: true }
    );

    await round([record("6")]);

    const endpoints = (await prisma.pushSubscription.findMany()).map((s: any) => s.endpoint);
    expect(endpoints).toEqual(["https://push.test/near/2"]);
    expect((await prisma.alertLog.findFirstOrThrow()).status).toBe("SENT");
  });

  it("marks the log FAILED with the reason when no browser took the push", async () => {
    await user("near", INSIDE);
    send.mockResolvedValue({ ok: false, gone: true, reason: "Push service answered 410." });

    await round([record("7")]);

    expect(await prisma.pushSubscription.count()).toBe(0);
    expect(await prisma.alertLog.findFirstOrThrow()).toMatchObject({
      status: "FAILED",
      failureReason: "Push service answered 410.",
    });
  });

  it("keeps a subscription the push service only refused for now", async () => {
    await user("near", INSIDE);
    send.mockResolvedValue({ ok: false, gone: false, reason: "Push service answered 503." });

    await round([record("8")]);

    expect(await prisma.pushSubscription.count()).toBe(1);
    expect((await prisma.alertLog.findFirstOrThrow()).status).toBe("FAILED");
  });

  it("one user's failed delivery does not stop the next", async () => {
    await user("first", NEXT_DOOR);
    await user("second", INSIDE);
    send.mockImplementation(async (target: any) => {
      if (target.endpoint.includes("/first/")) throw new Error("socket hang up");
      return { ok: true };
    });

    await round([record("9")]);

    const statusByUser = Object.fromEntries(
      (await prisma.alertLog.findMany()).map((log: any) => [log.userId, log.status])
    );
    expect(statusByUser).toEqual({ first: "FAILED", second: "SENT" });
  });

  it("does not send to an endpoint that moved to another user after the round read it", async () => {
    await user("near", INSIDE);
    await prisma.user.create({ data: { id: "new-owner", email: "new-owner@safewatch.test" } });
    // locate runs after subscriptions are read: move the browser then.
    const moving = {
      ...deps,
      locate: async (userIds: string[]) => {
        await prisma.pushSubscription.update({
          where: { endpoint: "https://push.test/near/1" },
          data: { userId: "new-owner" },
        });
        return deps.locate(userIds);
      },
    };

    await runIngestRound({ nws: async () => [], nyc311: async () => [record("13")] }, (incidents: unknown[]) =>
      notifyNearbyUsers(incidents, moving)
    );

    expect(send).not.toHaveBeenCalled();
    expect(await prisma.alert.count()).toBe(0);
  });

  it("sends with bounded concurrency, not one at a time and not all at once", async () => {
    const USERS = 12;
    for (let n = 0; n < USERS; n++) await user(`u${n}`, NEXT_DOOR);
    // Each send is held open until a full batch is waiting (or the last
    // stragglers arrive), so the peak doesn't depend on how fast the database
    // is. A full batch is released only after a pause, so an unbounded pool
    // has time to start more and push the peak past the limit. Serial
    // delivery never fills a batch and times out.
    let inFlight = 0;
    let peak = 0;
    let started = 0;
    let waiting: Array<() => void> = [];
    send.mockImplementation(async () => {
      started++;
      peak = Math.max(peak, ++inFlight);
      await new Promise<void>((resolve) => {
        waiting.push(resolve);
        const releaseAll = () => {
          const release = waiting;
          waiting = [];
          release.forEach((go) => go());
        };
        if (started === USERS) releaseAll();
        else if (waiting.length === DELIVERY_CONCURRENCY) setTimeout(releaseAll, 100);
      });
      inFlight--;
      return { ok: true };
    });

    await round([record("14")]);

    expect(send).toHaveBeenCalledTimes(USERS);
    expect(peak).toBe(DELIVERY_CONCURRENCY);
  });

  it("a failing push step never fails the round: the incidents stay saved", async () => {
    await user("near", INSIDE);
    const failing = () => Promise.reject(new Error("push step exploded"));

    await runIngestRound({ nws: async () => [], nyc311: async () => [record("10")] }, failing);

    expect(await prisma.incident.count()).toBe(1);
  });

  it("matches and writes nothing when push is not configured", async () => {
    await user("near", NEXT_DOOR);

    await runIngestRound({ nws: async () => [], nyc311: async () => [record("11")] }, (incidents: unknown[]) =>
      notifyNearbyUsers(incidents, { ...deps, enabled: () => false })
    );

    expect(send).not.toHaveBeenCalled();
    expect(await prisma.alert.count()).toBe(0);
  });

  it("is off by default: with no WEB_PUSH_* variables the real round sends nothing", async () => {
    await user("near", NEXT_DOOR);
    const saved = ["WEB_PUSH_PUBLIC_KEY", "WEB_PUSH_PRIVATE_KEY", "WEB_PUSH_SUBJECT"].map((name) => {
      const value = process.env[name];
      delete process.env[name];
      return [name, value] as const;
    });
    try {
      await runIngestRound({ nws: async () => [], nyc311: async () => [record("12")] });
    } finally {
      for (const [name, value] of saved) if (value !== undefined) process.env[name] = value;
    }

    expect(await prisma.alert.count()).toBe(0);
  });

  describe("radius and distance", () => {
    const subscribers = new Map([["u", [{ endpoint: "https://push.test/u", p256dh: "k", auth: "a" }]]]);
    const at = (latitude: number) => new Map([["u", { latitude, longitude: SCENE.longitude }]]);
    // Latitude offset whose great-circle distance is exactly `meters`.
    const degreesFor = (meters: number) => (meters / 6372797.560856) * (180 / Math.PI);

    it("includes a user exactly on the 1-mile boundary and excludes one just past it", () => {
      const edge = SCENE.latitude + degreesFor(NEARBY_PUSH_RADIUS_METERS);
      const past = SCENE.latitude + degreesFor(NEARBY_PUSH_RADIUS_METERS + 1);

      expect(matchNearby(SCENE, subscribers, at(edge - 1e-9))).toHaveLength(1);
      expect(matchNearby(SCENE, subscribers, at(past))).toHaveLength(0);
    });

    it.each([
      [50, "under 0.1 mi"],
      [161, "0.1 mi"],
      [1609.34 * 2.449, "2.4 mi"],
      [1609.34 * 9.96, "10 mi"],
    ])("%d m reads %s", (meters, text) => {
      expect(formatMiles(meters)).toBe(text);
    });
  });
});
