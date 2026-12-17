import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../packages/auth/src/auth", () => ({
  auth: async () => ({ user: { phoneNumber: "+15550000001", id: "sos-user" } }),
}));

// The dispatch job is handed to the worker through the queue. Tests have no
// Azurite, so the job helper is replaced: without this the Azure SDK retries
// against a queue that isn't there until the test times out. What the job then
// does is covered by sos-email.test.ts.
const { enqueueSosTriggered } = vi.hoisted(() => ({ enqueueSosTriggered: vi.fn() }));
vi.mock("../../packages/services/src/queue", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  enqueueSosTriggered,
}));

describe("SOS alert trigger", () => {
  let prisma: any;
  let POST: any;
  let resolveSosAlert: any;

  const COORDS = { latitude: 40.7128, longitude: -74.006 };

  const sos = (body: unknown) =>
    POST(
      new Request("http://localhost/api/v1/alerts", {
        method: "POST",
        headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
        body: typeof body === "string" ? body : JSON.stringify(body),
      })
    );

  beforeAll(async () => {
    // The PGlite door applies the real migrations when the client is created.
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;
    const dbModule = await import("@project/db");
    const routeModule = await import("../../apps/web/app/api/v1/alerts/route");

    prisma = dbModule.prisma;
    POST = routeModule.POST;
    resolveSosAlert = (await import("@project/domain")).resolveSosAlert;
  });

  beforeEach(async () => {
    await prisma.alert.deleteMany();
    await prisma.user.deleteMany();

    await prisma.user.create({
      data: {
        id: "sos-user",
        email: "sos-user@example.com",
        phoneNumber: "+15550000001",
        password: "hashed-password",
      },
    });
    await prisma.user.create({
      data: {
        id: "other-user",
        email: "other-user@example.com",
        phoneNumber: "+15550000002",
        password: "hashed-password",
        emergencyContacts: {
          create: { firstName: "Not", lastName: "Mine", phoneNumber: "+15550000099" },
        },
      },
    });
  });

  it("creates an EMERGENCY alert with one pending EMAIL log per contact of the current user", async () => {
    const mine = await Promise.all(
      ["+15550000010", "+15550000011"].map((phoneNumber) =>
        prisma.emergencyContact.create({
          data: { firstName: "Avery", lastName: "Stone", phoneNumber, userId: "sos-user" },
        })
      )
    );

    const response = await sos({ latitude: 40.7128, longitude: -74.006, message: "Help" });

    expect(response.status).toBe(201);
    const payload = await response.json();
    expect(payload.severity).toBe("EMERGENCY");
    expect(payload.audience).toBe("EMERGENCY_CONTACTS");
    expect(payload.status).toBe("ACTIVE");
    expect(payload.body).toContain("40.7128, -74.006");
    expect(payload.body).toContain("Help");
    // The sender, from the session: what ties the SOS to its sender once its
    // contacts are deleted (docs/specs/alerts/trigger-sos.md).
    const stored = await prisma.alert.findUniqueOrThrow({ where: { id: payload.id } });
    expect(stored.senderId).toBe("sos-user");

    const logs = await prisma.alertLog.findMany({ where: { alertId: payload.id } });
    expect(logs.map((l: any) => l.emergencyContactId).sort()).toEqual(
      mine.map((c: any) => c.id).sort()
    );
    expect(logs.every((l: any) => l.channel === "EMAIL" && l.status === "PENDING")).toBe(true);
  });

  it("rejects out-of-range coordinates with 400 and writes nothing", async () => {
    await prisma.emergencyContact.create({
      data: { firstName: "Avery", lastName: "Stone", phoneNumber: "+15550000010", userId: "sos-user" },
    });

    const response = await sos({ latitude: 91, longitude: 0 });

    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("VALIDATION_ERROR");
    expect(await prisma.alert.count()).toBe(0);
  });

  it("rejects a malformed JSON body with 400", async () => {
    const response = await sos("{not json");

    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("VALIDATION_ERROR");
  });

  it("returns 409 and writes no second alert while an SOS of this user's is unresolved", async () => {
    await prisma.emergencyContact.create({
      data: { firstName: "Avery", lastName: "Stone", phoneNumber: "+15550000010", userId: "sos-user" },
    });

    expect((await sos(COORDS)).status).toBe(201);

    const second = await sos(COORDS);

    expect(second.status).toBe(409);
    expect((await second.json()).error.code).toBe("SOS_ALREADY_ACTIVE");
    expect(await prisma.alert.count()).toBe(1);
    expect(await prisma.alertLog.count()).toBe(1);
  });

  it("lets the same user trigger again once they have marked themselves safe", async () => {
    await prisma.emergencyContact.create({
      data: { firstName: "Avery", lastName: "Stone", phoneNumber: "+15550000010", userId: "sos-user" },
    });

    const first = await (await sos(COORDS)).json();
    await resolveSosAlert("sos-user", first.id);

    expect((await sos(COORDS)).status).toBe(201);
    expect(await prisma.alert.count()).toBe(2);
  });

  it("does not let another user's active SOS block this user", async () => {
    await prisma.emergencyContact.create({
      data: { firstName: "Avery", lastName: "Stone", phoneNumber: "+15550000010", userId: "sos-user" },
    });
    const theirs = await prisma.emergencyContact.findFirstOrThrow({
      where: { userId: "other-user" },
    });
    await prisma.alert.create({
      data: {
        title: "SOS alert",
        body: "theirs",
        severity: "EMERGENCY",
        audience: "EMERGENCY_CONTACTS",
        status: "ACTIVE",
        logs: { create: { emergencyContactId: theirs.id, channel: "EMAIL", status: "PENDING" } },
      },
    });

    const response = await sos(COORDS);

    expect(response.status).toBe(201);
    expect(await prisma.alert.count()).toBe(2);
  });

  it("returns 409 when the current user has no emergency contacts and writes nothing", async () => {
    const response = await sos({ latitude: 40.7128, longitude: -74.006 });

    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("NO_EMERGENCY_CONTACTS");
    expect(await prisma.alert.count()).toBe(0);
    expect(await prisma.alertLog.count()).toBe(0);
  });
});

// Verification for POST flow:
// pnpm vitest run tests/integration/sos-trigger.test.ts
