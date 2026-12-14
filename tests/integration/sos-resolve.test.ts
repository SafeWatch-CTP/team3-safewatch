import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../packages/auth/src/auth", () => ({
  auth: async () => ({ user: { phoneNumber: "+15550000001", id: "sos-user" } }),
}));

// The dispatch job is handed to the worker through the queue, and tests have
// no Azurite. Same stand-in as sos-trigger.test.ts.
const { enqueueSosTriggered } = vi.hoisted(() => ({ enqueueSosTriggered: vi.fn() }));
vi.mock("../../packages/services/src/queue", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  enqueueSosTriggered,
}));

// Marking yourself safe: docs/specs/alerts/sos-resolve.md
describe("SOS resolve", () => {
  let prisma: any;
  let triggerPOST: any;
  let activeGET: any;
  let resolvePUT: any;
  let dispatchSosAlert: any;

  const COORDS = { latitude: 40.7128, longitude: -74.006 };

  const trigger = () =>
    triggerPOST(
      new Request("http://localhost/api/v1/alerts", {
        method: "POST",
        headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
        body: JSON.stringify(COORDS),
      })
    );

  const resolve = (id: string) =>
    resolvePUT(new Request(`http://localhost/api/v1/alerts/${id}/resolve`, { headers: { Origin: "http://localhost:3000" }, method: "PUT" }), {
      params: Promise.resolve({ id }),
    });

  beforeAll(async () => {
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;
    prisma = (await import("@project/db")).prisma;
    triggerPOST = (await import("../../apps/web/app/api/v1/alerts/route")).POST;
    activeGET = (await import("../../apps/web/app/api/v1/alerts/active/route")).GET;
    resolvePUT = (await import("../../apps/web/app/api/v1/alerts/[id]/resolve/route")).PUT;
    dispatchSosAlert = (await import("../../apps/worker/src/sos-email")).dispatchSosAlert;
  });

  beforeEach(async () => {
    await prisma.alert.deleteMany();
    await prisma.user.deleteMany();
    await prisma.user.create({
      data: {
        id: "sos-user",
        email: "sos-user@example.com",
        password: "hashed",
        emergencyContacts: {
          create: {
            firstName: "Avery",
            lastName: "Stone",
            phoneNumber: "+15550000010",
            email: "avery@example.com",
          },
        },
      },
    });
    await prisma.user.create({
      data: {
        id: "other-user",
        email: "other-user@example.com",
        password: "hashed",
        emergencyContacts: {
          create: { firstName: "Not", lastName: "Mine", phoneNumber: "+15550000099" },
        },
      },
    });
  });

  it("reports no active SOS before one is raised", async () => {
    const response = await activeGET();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ alert: null });
  });

  it("reports the user's own active SOS, body and all", async () => {
    const alert = await (await trigger()).json();

    const payload = await (await activeGET()).json();

    expect(payload.alert.id).toBe(alert.id);
    expect(payload.alert.body).toContain("40.7128, -74.006");
  });

  it("marks the alert RESOLVED and stops reporting it as active", async () => {
    const alert = await (await trigger()).json();

    const response = await resolve(alert.id);

    expect(response.status).toBe(200);
    expect((await response.json()).status).toBe("RESOLVED");
    expect((await prisma.alert.findUnique({ where: { id: alert.id } })).status).toBe("RESOLVED");
    expect(await (await activeGET()).json()).toEqual({ alert: null });
  });

  it("succeeds and changes nothing when the same alert is resolved twice", async () => {
    const alert = await (await trigger()).json();

    expect((await resolve(alert.id)).status).toBe(200);
    const second = await resolve(alert.id);

    expect(second.status).toBe(200);
    expect((await second.json()).status).toBe("RESOLVED");
  });

  it("answers 404 for another user's SOS and leaves it alone", async () => {
    const theirs = await prisma.emergencyContact.findFirstOrThrow({ where: { userId: "other-user" } });
    const alert = await prisma.alert.create({
      data: {
        title: "SOS alert",
        body: "theirs",
        severity: "EMERGENCY",
        audience: "EMERGENCY_CONTACTS",
        logs: { create: { emergencyContactId: theirs.id, channel: "EMAIL", status: "PENDING" } },
      },
    });

    const response = await resolve(alert.id);

    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("NOT_FOUND");
    expect((await prisma.alert.findUnique({ where: { id: alert.id } })).status).toBe("ACTIVE");
  });

  it("answers 404 for an id that is not an SOS at all", async () => {
    const alert = await prisma.alert.create({
      data: { title: "Flood warning", body: "city wide", severity: "WARNING", audience: "ALL_USERS" },
    });

    expect((await resolve(alert.id)).status).toBe(404);
  });

  it("answers 404 for an unknown id", async () => {
    expect((await resolve("no-such-alert")).status).toBe(404);
  });

  it("never reports another user's active SOS as this user's", async () => {
    const theirs = await prisma.emergencyContact.findFirstOrThrow({ where: { userId: "other-user" } });
    await prisma.alert.create({
      data: {
        title: "SOS alert",
        body: "theirs",
        severity: "EMERGENCY",
        audience: "EMERGENCY_CONTACTS",
        logs: { create: { emergencyContactId: theirs.id, channel: "EMAIL", status: "PENDING" } },
      },
    });

    expect(await (await activeGET()).json()).toEqual({ alert: null });
  });

  it("sends no email for an SOS resolved before the worker reached it", async () => {
    const alert = await (await trigger()).json();
    await resolve(alert.id);

    const send = vi.fn(async () => ({ ok: true }));
    const summary = await dispatchSosAlert(alert.id, {
      enabled: () => true,
      send,
      now: () => new Date(),
    });

    expect(send).not.toHaveBeenCalled();
    expect(summary).toEqual({ claimed: 1, sent: 0, failed: 1 });
    const [log] = await prisma.alertLog.findMany({ where: { alertId: alert.id } });
    expect(log.status).toBe("FAILED");
    expect(log.failureReason).toBe("alert RESOLVED");
  });
});
