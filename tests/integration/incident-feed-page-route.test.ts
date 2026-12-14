import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { authMock } = vi.hoisted(() => ({ authMock: vi.fn() }));
vi.mock("../../packages/auth/src/auth", () => ({ auth: authMock }));

describe("GET /api/v1/incidents/feed", () => {
  let prisma: typeof import("@project/db").prisma;
  let GET: typeof import("../../apps/web/app/api/v1/incidents/feed/route").GET;

  beforeAll(async () => {
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;
    prisma = (await import("@project/db")).prisma;
    GET = (await import("../../apps/web/app/api/v1/incidents/feed/route")).GET;
  });

  beforeEach(async () => {
    await prisma.incident.deleteMany();
    authMock.mockReset();
    authMock.mockResolvedValue({ user: { phoneNumber: "+15550000001", id: "viewer" } });
  });

  it("returns a filtered first page and a cursor for the remaining incident", async () => {
    await prisma.incident.createMany({
      data: Array.from({ length: 51 }, (_, n) => ({
        title: `Fire ${n}`,
        severity: "LOW" as const,
        category: "FIRE" as const,
        createdAt: new Date("2025-02-01T00:00:00Z"),
      })),
    });
    await prisma.incident.create({
      data: { title: "Medical", severity: "LOW", category: "MEDICAL" },
    });
    const first = await GET(new Request("http://localhost/api/v1/incidents/feed?category=FIRE"));
    const page = await first.json();
    expect(first.status).toBe(200);
    expect(page.incidents).toHaveLength(50);
    expect(page.incidents.every((row: { category: string }) => row.category === "FIRE")).toBe(true);
    const params = new URLSearchParams({ category: "FIRE", ...page.next });
    const second = await GET(new Request(`http://localhost/api/v1/incidents/feed?${params}`));
    const last = await second.json();
    expect(last.incidents).toHaveLength(1);
    expect(last.incidents[0].category).toBe("FIRE");
    expect(last.next).toBeNull();
    expect(page.incidents.map((row: { id: string }) => row.id)).not.toContain(last.incidents[0].id);
  });

  it("rejects malformed cursors and signed-out requests", async () => {
    const invalid = await GET(new Request("http://localhost/api/v1/incidents/feed?id=invalid"));
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({ error: { code: "VALIDATION_ERROR", message: "Invalid feed page." } });
    authMock.mockResolvedValue(null);
    const signedOut = await GET(new Request("http://localhost/api/v1/incidents/feed"));
    expect(signedOut.status).toBe(401);
  });

  it("searches all matching records before pagination and keeps the category", async () => {
    await prisma.incident.createMany({
      data: [
        ...Array.from({ length: 51 }, (_, n) => ({
          title: `Incident ${n}`, description: "FLOOD warning", severity: "LOW" as const,
          category: "FIRE" as const, createdAt: new Date("2025-02-01T00:00:00Z"),
        })),
        { title: "Flood elsewhere", severity: "LOW", category: "MEDICAL" },
        { title: "Flood resolved", severity: "LOW", category: "FIRE", status: "RESOLVED" },
        { title: "Unrelated", severity: "LOW", category: "FIRE" },
      ],
    });
    const first = await GET(new Request("http://localhost/api/v1/incidents/feed?category=FIRE&q=%20flood%20"));
    const page = await first.json();
    expect(first.status).toBe(200);
    expect(page.incidents).toHaveLength(50);
    const params = new URLSearchParams({ category: "FIRE", q: "flood", ...page.next });
    const second = await GET(new Request(`http://localhost/api/v1/incidents/feed?${params}`));
    const last = await second.json();
    expect(last.incidents).toHaveLength(1);
    expect(last.incidents[0].description).toBe("FLOOD warning");
    expect(last.next).toBeNull();
    expect(page.incidents.map((row: { id: string }) => row.id)).not.toContain(last.incidents[0].id);
  });

  it("matches title, description and address literally, and rejects oversized searches", async () => {
    await prisma.incident.createMany({
      data: [
        { title: "Flooding", severity: "LOW" },
        { title: "Description match", description: "FLOOD near a river", severity: "LOW" },
        { title: "Address match", address: "Flood Street", severity: "LOW" },
        { title: "Unrelated", severity: "LOW" },
        { title: "100% blocked", severity: "LOW" },
      ],
    });
    const response = await GET(new Request("http://localhost/api/v1/incidents/feed?q=fLoOd"));
    const page = await response.json();
    expect(page.incidents.map((row: { title: string }) => row.title).sort()).toEqual([
      "Address match", "Description match", "Flooding",
    ]);
    const literal = await GET(new Request("http://localhost/api/v1/incidents/feed?q=%25"));
    expect((await literal.json()).incidents.map((row: { title: string }) => row.title)).toEqual(["100% blocked"]);
    const invalid = await GET(new Request(`http://localhost/api/v1/incidents/feed?q=${"x".repeat(101)}`));
    expect(invalid.status).toBe(400);
  });
});
