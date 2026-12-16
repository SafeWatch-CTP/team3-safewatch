import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { authMock } = vi.hoisted(() => ({ authMock: vi.fn() }));
vi.mock("../../packages/auth/src/auth", () => ({ auth: authMock }));

// The map's refresh read: docs/specs/incidents/incident-map.md, "Refresh".
describe("GET /api/v1/incidents — the map's refresh read", () => {
  let prisma: any;
  let GET: any;
  let listRecentIncidents: any;
  let listMapIncidents: any;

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
    ({ listRecentIncidents, listMapIncidents } = await import("@project/domain"));
    GET = (await import("../../apps/web/app/api/v1/incidents/route")).GET;
  });

  beforeEach(async () => {
    await prisma.incident.deleteMany();
    await prisma.user.deleteMany();
    await prisma.user.create({ data: { id: "viewer", email: "viewer@example.com" } });
    authMock.mockReset();
    authMock.mockResolvedValue({ user: { phoneNumber: "+15550000001", id: "viewer" } });
  });

  it("returns the page's list, in the same order, cut to the map's fields", async () => {
    await incident("Older fire", 30);
    await incident("Newer fire", 5, { source: "USER_REPORT", reporterId: "viewer" });
    await incident("Resolved fire", 1, { status: "RESOLVED" });
    await incident("Feed-only transit notice", 2, { source: "mta", latitude: null, longitude: null });

    const response = await GET();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const { incidents } = await response.json();
    const feed = await listRecentIncidents();
    const located = feed.filter(
      (item: any) => item.latitude !== null && item.longitude !== null
    );
    expect(incidents.map((item: any) => item.id)).toEqual(located.map((item: any) => item.id));
    expect((await listMapIncidents()).map((item: any) => item.id)).toEqual(located.map((item: any) => item.id));
    expect(incidents.map((item: any) => item.title)).toEqual(["Newer fire", "Older fire"]);
    expect(Object.keys(incidents[0]).sort()).toEqual(
      ["address", "category", "createdAt", "id", "isCommunityReport", "latitude", "longitude", "severity", "sourceLabel", "status", "title"]
    );
    expect(incidents[0].isCommunityReport).toBe(true);
    expect(incidents[1].sourceLabel).toBeNull();
    expect(JSON.stringify(incidents)).not.toContain("Details about");
  });

  it("keeps an older located incident when 50 newer ones have no coordinates", async () => {
    await incident("Noise complaint", 120, { source: "nyc311", severity: "LOW" });
    await prisma.incident.createMany({
      data: Array.from({ length: 50 }, (_, n) => ({
        title: `Transit alert ${n}`,
        severity: "MEDIUM",
        source: "mta",
        latitude: null,
        longitude: null,
        createdAt: new Date(Date.now() - n * 60_000),
      })),
    });

    const response = await GET();
    const { incidents } = await response.json();
    expect(response.status).toBe(200);
    expect(incidents.map((item: { title: string }) => item.title)).toEqual(["Noise complaint"]);
  });

  it("takes 50 located incidents, never counting the location-less ones", async () => {
    await prisma.incident.createMany({
      data: Array.from({ length: 52 }, (_, n) => ({
        title: `Incident ${n}`,
        severity: "LOW",
        latitude: n === 0 ? null : 40.7,
        longitude: n === 0 ? null : -74,
        createdAt: new Date(Date.UTC(2025, 0, 1, 0, 0, 52 - n)),
      })),
    });

    const response = await GET();
    const titles = (await response.json()).incidents.map((item: { title: string }) => item.title);
    expect(titles).toEqual(Array.from({ length: 50 }, (_, n) => `Incident ${n + 1}`));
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
