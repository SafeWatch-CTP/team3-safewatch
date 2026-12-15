import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The domain package also exports location queries; keep Upstash out of it.
vi.mock("../../packages/redis/src/index.ts", () => ({
  updateUserLocation: vi.fn(),
  getUserLocation: vi.fn(),
  getIncidentIdsInRadius: vi.fn(async () => []),
}));

// The /alerts feed query: docs/specs/alerts/alert-feed.md
describe("listAlertFeed", () => {
  let prisma: any;
  let listAlertFeed: any;
  let setAlertState: any;

  const NOW = new Date("2026-12-07T12:00:00Z");
  const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);

  const incident = (category: string) =>
    prisma.incident.create({
      data: { title: "Incident", category, severity: "HIGH", latitude: 40.7, longitude: -74 },
    });
  const alertFor = async (
    target: { userId?: string; emergencyContactId?: string },
    {
      title = "Alert",
      sentAt = hoursAgo(1),
      incidentId = undefined as string | undefined,
      severity = "CRITICAL",
      distanceMeters = undefined as number | undefined,
    } = {}
  ) =>
    prisma.alert.create({
      data: {
        title,
        body: `${title} body`,
        severity,
        incidentId,
        logs: { create: { ...target, channel: "PUSH", status: "SENT", sentAt, distanceMeters } },
      },
    });

  // The one AlertLog row of an alert, which is what the feed and every move
  // are keyed by — never the Alert's own id.
  const logIdOf = async (alertId: string) =>
    (await prisma.alertLog.findFirstOrThrow({ where: { alertId }, select: { id: true } })).id;

  beforeAll(async () => {
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;
    prisma = (await import("@project/db")).prisma;
    ({ listAlertFeed, setAlertState } = await import("@project/domain"));
  });

  beforeEach(async () => {
    await prisma.alertLog.deleteMany();
    await prisma.alert.deleteMany();
    await prisma.incident.deleteMany();
    await prisma.emergencyContact.deleteMany();
    await prisma.user.deleteMany();
    for (const id of ["alice", "bob"]) {
      await prisma.user.create({ data: { id, email: `${id}@safewatch.test` } });
    }
  });

  it("returns only the user's own alerts, newest first, as feed rows", async () => {
    const fire = await incident("FIRE");
    await alertFor({ userId: "alice" }, { title: "Older", sentAt: hoursAgo(5), incidentId: fire.id });
    const newer = await alertFor({ userId: "alice" }, { title: "Newer", sentAt: hoursAgo(1), incidentId: fire.id });
    await alertFor({ userId: "bob" }, { title: "Bob's", incidentId: fire.id });
    const contact = await prisma.emergencyContact.create({
      data: { userId: "alice", firstName: "Sam", lastName: "Lee", phoneNumber: "+12125550100" },
    });
    await alertFor({ emergencyContactId: contact.id }, { title: "SOS to a contact" });

    const rows = await listAlertFeed("alice", NOW);

    // A row is one delivery to this user, so its id is the AlertLog's.
    const newerLog = await prisma.alertLog.findFirstOrThrow({ where: { alertId: newer.id } });
    expect(rows.map((row: any) => row.title)).toEqual(["Newer", "Older"]);
    expect(rows[0]).toEqual({
      id: newerLog.id,
      title: "Newer",
      body: "Newer body",
      severity: "CRITICAL",
      type: "FIRE",
      receivedAt: hoursAgo(1).toISOString(),
      // A new alert is unread, not dismissed, and carries whatever distance
      // was recorded when it was raised.
      readAt: null,
      dismissedAt: null,
      distanceMeters: null,
    });
  });

  it("drops alerts older than seven days", async () => {
    await alertFor({ userId: "alice" }, { title: "Last week", sentAt: hoursAgo(7 * 24 - 1) });
    await alertFor({ userId: "alice" }, { title: "Too old", sentAt: hoursAgo(7 * 24 + 1) });

    const rows = await listAlertFeed("alice", NOW);

    expect(rows.map((row: any) => row.title)).toEqual(["Last week"]);
  });

  it("types an uncategorized incident's alert as OTHER and one with no incident as SOS", async () => {
    const unknown = await incident("UNCATEGORIZED");
    await alertFor({ userId: "alice" }, { title: "Unknown", sentAt: hoursAgo(1), incidentId: unknown.id });
    await alertFor({ userId: "alice" }, { title: "No incident", sentAt: hoursAgo(2) });

    const rows = await listAlertFeed("alice", NOW);

    expect(rows.map((row: any) => [row.title, row.type])).toEqual([
      ["Unknown", "OTHER"],
      ["No incident", "SOS"],
    ]);
  });

  it("carries the recorded distance through to the feed row, and null when none was recorded", async () => {
    const fire = await incident("FIRE");
    await alertFor({ userId: "alice" }, { title: "Near", sentAt: hoursAgo(1), incidentId: fire.id, distanceMeters: 2253 });
    await alertFor({ userId: "alice" }, { title: "SOS", sentAt: hoursAgo(2) });

    const rows = await listAlertFeed("alice", NOW);

    expect(rows.map((row: any) => [row.title, row.distanceMeters])).toEqual([
      ["Near", 2253],
      ["SOS", null],
    ]);
  });

  describe("setAlertState", () => {
    it("marks the user's own alert read, and the feed says so", async () => {
      const alert = await alertFor({ userId: "alice" }, { title: "Mine" });
      const id = await logIdOf(alert.id);

      expect(await setAlertState("alice", id, "read")).toBe("read");

      const [row] = await listAlertFeed("alice", NOW);
      expect(row.readAt).not.toBeNull();
      expect(row.dismissedAt).toBeNull();
    });

    it("refuses another user's alert and leaves it untouched", async () => {
      const alert = await alertFor({ userId: "bob" }, { title: "Bob's" });
      const id = await logIdOf(alert.id);

      expect(await setAlertState("alice", id, "dismissed")).toBeNull();

      const log = await prisma.alertLog.findUniqueOrThrow({ where: { id } });
      expect(log.dismissedAt).toBeNull();
    });

    it("answers the same way for an id that does not exist", async () => {
      expect(await setAlertState("alice", "no-such-log", "read")).toBeNull();
    });

    it("returns an alert to the inbox by clearing both timestamps", async () => {
      const alert = await alertFor({ userId: "alice" });
      const id = await logIdOf(alert.id);

      await setAlertState("alice", id, "read");
      await setAlertState("alice", id, "dismissed");
      expect(await setAlertState("alice", id, "inbox")).toBe("inbox");

      const log = await prisma.alertLog.findUniqueOrThrow({ where: { id } });
      expect(log.readAt).toBeNull();
      expect(log.dismissedAt).toBeNull();
    });

    it("dismisses without clearing readAt, so the row knows it was read", async () => {
      const alert = await alertFor({ userId: "alice" });
      const id = await logIdOf(alert.id);

      await setAlertState("alice", id, "read");
      await setAlertState("alice", id, "dismissed");

      const log = await prisma.alertLog.findUniqueOrThrow({ where: { id } });
      expect(log.readAt).not.toBeNull();
      expect(log.dismissedAt).not.toBeNull();
    });

    it("succeeds when the state is already the one asked for, so a retry is not an error", async () => {
      const alert = await alertFor({ userId: "alice" });
      const id = await logIdOf(alert.id);

      expect(await setAlertState("alice", id, "read")).toBe("read");
      expect(await setAlertState("alice", id, "read")).toBe("read");
    });

    it("does not reach an alert addressed to an emergency contact", async () => {
      const contact = await prisma.emergencyContact.create({
        data: { userId: "alice", firstName: "Sam", lastName: "Lee", phoneNumber: "+12125550100" },
      });
      const alert = await alertFor({ emergencyContactId: contact.id }, { title: "SOS to Sam" });
      const id = await logIdOf(alert.id);

      expect(await setAlertState("alice", id, "read")).toBeNull();
    });
  });
});
