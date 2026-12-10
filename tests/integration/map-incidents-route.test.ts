import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { authMock } = vi.hoisted(() => ({ authMock: vi.fn() }));
vi.mock("../../packages/auth/src/auth", () => ({ auth: authMock }));

// The map's refresh read: docs/specs/incidents/incident-map.md, "Refresh".
describe("GET /api/v1/incidents — the map's refresh read", () => {
  let prisma: any;
  let GET: any;
  let listRecentIncidents: any;

  const incident = (title: string, minutesAgo: number, extra: Record<string, unknown> = {}) =>
    prisma.incident.create({
      data: {
        title,
        description: `Details about ${title}`,
        severity: "HIGH",
        latitude: 40.7,
        longitude: -74,
        createdAt: new Date(Date.now() - minutesAgo * 60_000),
        ...extra,
      },
    });

  beforeAll(async () => {
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;
    prisma = (await import("@project/db")).prisma;
    ({ listRecentIncidents } = await import("@project/domain"));
    GET = (await import("../../apps/web/app/api/v1/incidents/route")).GET;
  });

  beforeEach(async () => {
    await prisma.incident.deleteMany();
    await prisma.user.deleteMany();
    await prisma.user.create({ data: { id: "viewer", email: "viewer@example.com" } });
    authMock.mockReset();
    authMock.mockResolvedValue({ user: { id: "viewer" } });
  });

  it("returns the page's list, in the same order, cut to the map's fields", async () => {
    await incident("Older fire", 30);
    await incident("Newer fire", 5, { source: "USER_REPORT", reporterId: "viewer" });
    await incident("Resolved fire", 1, { status: "RESOLVED" });

    const response = await GET();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const { incidents } = await response.json();
    const expected = await listRecentIncidents();
    expect(incidents.map((item: any) => item.id)).toEqual(expected.map((item: any) => item.id));
    expect(incidents.map((item: any) => item.title)).toEqual(["Newer fire", "Older fire"]);
    expect(Object.keys(incidents[0]).sort()).toEqual(
      ["address", "category", "createdAt", "id", "isCommunityReport", "latitude", "longitude", "severity", "status", "title"]
    );
    expect(incidents[0].isCommunityReport).toBe(true);
    expect(JSON.stringify(incidents)).not.toContain("Details about");
  });

  it("refuses a signed-out caller in the standard shape", async () => {
    authMock.mockResolvedValue(null);

    const response = await GET();

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: { code: "UNAUTHORIZED", message: "Authentication is required." },
    });
  });

  it("answers a failed read with the standard error shape, leaking nothing", async () => {
    const broken = vi.spyOn(prisma.incident, "findMany").mockRejectedValue(new Error("connect ECONNREFUSED 127.0.0.1:5432"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const response = await GET();

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({
        error: { code: "INTERNAL_ERROR", message: "Something went wrong." },
      });
    } finally {
      broken.mockRestore();
      logged.mockRestore();
    }
  });
});
