import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { authMock } = vi.hoisted(() => ({ authMock: vi.fn() }));
vi.mock("../../packages/auth/src/auth", () => ({
  auth: authMock,
}));

// The domain package also exports location queries; keep Upstash out of it.
vi.mock("../../packages/redis/src/index.ts", () => ({
  updateUserLocation: vi.fn(),
  getUserLocation: vi.fn(),
  getIncidentIdsInRadius: vi.fn(async () => []),
}));

// PUT/DELETE /api/v1/push/subscription: docs/specs/alerts/nearby-incident-push.md
describe("push subscription routes", () => {
  let PUT: any;
  let DELETE: any;
  let prisma: any;

  const ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc123";
  const subscription = (overrides: Record<string, unknown> = {}) => ({
    endpoint: ENDPOINT,
    keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" },
    ...overrides,
  });
  const call = (handler: any, method: string, body: unknown) =>
    handler(
      new Request("http://localhost/api/v1/push/subscription", {
        method,
        headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
        body: typeof body === "string" ? body : JSON.stringify(body),
      })
    );
  const signedInAs = (id: string) => authMock.mockResolvedValue({ user: { phoneNumber: "+15550000001", id } });

  beforeAll(async () => {
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;
    prisma = (await import("@project/db")).prisma;
    ({ PUT, DELETE } = await import("../../apps/web/app/api/v1/push/subscription/route"));
  });

  beforeEach(async () => {
    await prisma.pushSubscription.deleteMany();
    await prisma.user.deleteMany();
    for (const id of ["alice", "bob"]) {
      await prisma.user.create({ data: { id, email: `${id}@safewatch.test` } });
    }
    authMock.mockReset();
    signedInAs("alice");
  });

  it("requires a session for both methods and stores nothing signed out", async () => {
    authMock.mockResolvedValue(null);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      for (const [handler, method] of [[PUT, "PUT"], [DELETE, "DELETE"]] as const) {
        const response = await call(handler, method, subscription());
        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({
          error: { code: "UNAUTHORIZED", message: "Authentication is required." },
        });
      }
      expect(await prisma.pushSubscription.count()).toBe(0);
    } finally {
      logged.mockRestore();
    }
  });

  it("stores the subscription for the session's user, never one named in the body", async () => {
    const response = await call(PUT, "PUT", { ...subscription(), userId: "bob" });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ endpoint: ENDPOINT });
    const rows = await prisma.pushSubscription.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: "alice", endpoint: ENDPOINT, auth: "tBHItJI5svbpez7KI4CCXg" });
  });

  it("sending the same endpoint again updates its keys instead of adding a row", async () => {
    await call(PUT, "PUT", subscription());
    await call(PUT, "PUT", subscription({ keys: { p256dh: "BNew", auth: "newAuth" } }));

    const rows = await prisma.pushSubscription.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ p256dh: "BNew", auth: "newAuth" });
  });

  it("acknowledges a foreign endpoint without changing owner or keys", async () => {
    signedInAs("bob");
    await call(PUT, "PUT", subscription());
    signedInAs("alice");

    const response = await call(PUT, "PUT", subscription({ keys: { p256dh: "BNew", auth: "newAuth" } }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ endpoint: ENDPOINT });
    const rows = await prisma.pushSubscription.findMany();
    expect(rows).toMatchObject([{ userId: "bob", ...subscription().keys }]);
    expect((await call(PUT, "PUT", subscription({ refreshOnly: true }))).status).toBe(404);
    expect((await call(PUT, "PUT", subscription({ endpoint: ENDPOINT + "2", refreshOnly: true }))).status).toBe(404);
  });

  it("keeps keys paired with the first owner during concurrent claims", async () => {
    const { savePushSubscription } = await import("../../packages/domain/src/queries/push");
    await Promise.all(["alice", "bob"].map(userId =>
      savePushSubscription(userId, { endpoint: ENDPOINT, keys: { p256dh: userId, auth: userId } })));
    const row = await prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint: ENDPOINT } });
    expect(row.p256dh).toBe(row.userId);
    expect(row.auth).toBe(row.userId);
    await savePushSubscription(row.userId === "bob" ? "alice" : "bob", subscription());
    expect(await prisma.pushSubscription.findFirst()).toEqual(row);
  });

  it.each([
    ["an http endpoint", subscription({ endpoint: "http://push.test/abc" }), "endpoint must be an https URL."],
    ["a non-URL endpoint", subscription({ endpoint: "not a url" }), "endpoint must be a URL."],
    ["an endpoint over 2048 characters", subscription({ endpoint: `https://push.test/${"a".repeat(2048)}` }), "endpoint must be at most 2048 characters."],
    ["missing keys", { endpoint: ENDPOINT }, "keys is required."],
    ["a key that is not base64url", subscription({ keys: { p256dh: "not/base64+", auth: "x" } }), "keys.p256dh must be base64url."],
    ["an empty auth key", subscription({ keys: { p256dh: "BNcR", auth: "" } }), "keys.auth is required."],
  ])("rejects %s with 400 and stores nothing", async (_case, body, message) => {
    const response = await call(PUT, "PUT", body);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: "VALIDATION_ERROR", message } });
    expect(await prisma.pushSubscription.count()).toBe(0);
  });

  it.each([
    "https://internal.service.local/hook",
    "https://fcm.googleapis.com:8443/fcm/send/abc",
    "https://evil.example/fcm.googleapis.com",
  ])("refuses %s: the worker only ever calls browser push services", async (endpoint) => {
    const response = await call(PUT, "PUT", subscription({ endpoint }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "VALIDATION_ERROR", message: "endpoint is not a known push service." },
    });
    expect(await prisma.pushSubscription.count()).toBe(0);
  });

  it("rejects a body that is not JSON", async () => {
    const response = await call(PUT, "PUT", "{not json");

    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("VALIDATION_ERROR");
  });

  it("deletes the caller's own subscription with 204", async () => {
    await call(PUT, "PUT", subscription());

    const response = await call(DELETE, "DELETE", { endpoint: ENDPOINT });

    expect(response.status).toBe(204);
    expect(await prisma.pushSubscription.count()).toBe(0);
  });

  it("answers 404 for another user's endpoint and leaves it alone", async () => {
    signedInAs("bob");
    await call(PUT, "PUT", subscription());
    signedInAs("alice");

    const response = await call(DELETE, "DELETE", { endpoint: ENDPOINT });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: { code: "NOT_FOUND", message: "Push subscription not found." } });
    expect((await prisma.pushSubscription.findFirstOrThrow()).userId).toBe("bob");
  });

  it("answers 404 for an endpoint nobody holds", async () => {
    const response = await call(DELETE, "DELETE", { endpoint: "https://push.test/unknown" });

    expect(response.status).toBe(404);
  });

  it("validates the DELETE body too", async () => {
    const response = await call(DELETE, "DELETE", { endpoint: "ftp://push.test/abc" });

    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("VALIDATION_ERROR");
  });
});
