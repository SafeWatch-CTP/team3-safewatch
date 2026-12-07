import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { queryRawMock } = vi.hoisted(() => ({
  queryRawMock: vi.fn(),
}));

vi.mock("@project/db", () => ({
  prisma: { $queryRaw: queryRawMock },
}));

describe("GET /api/health", () => {
  let GET: () => Promise<Response>;
  const fetchMock = vi.fn<typeof fetch>();

  beforeAll(async () => {
    GET = (await import("../../apps/web/app/api/health/route")).GET;
  });

  beforeEach(() => {
    queryRawMock.mockReset().mockResolvedValue([{ "?column?": 1 }]);
    vi.stubEnv("SAFETY_FACILITIES_OVERPASS_URL", "");
    vi.stubEnv("GEOCODER_PHOTON_URL", "");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("reports database and local fixture health", async () => {
    const response = await GET();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "ok",
      db: "ok",
      safetyFacilities: { source: "sample", status: "ok" },
      geocoder: { source: "sample", status: "ok" },
    });
  });

  it("does not report ready when facility configuration is invalid", async () => {
    vi.stubEnv("SAFETY_FACILITIES_OVERPASS_URL", "file:///tmp/overpass");

    const response = await GET();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      status: "ok",
      db: "ok",
      safetyFacilities: { source: "overpass", status: "error" },
      geocoder: { source: "sample", status: "ok" },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports a configured address lookup without calling it", async () => {
    vi.stubEnv("GEOCODER_PHOTON_URL", "https://photon.test/api");

    const response = await GET();

    expect(response.status).toBe(200);
    expect((await response.json()).geocoder).toEqual({ source: "photon", status: "configured" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not report ready when address-lookup configuration is invalid", async () => {
    vi.stubEnv("GEOCODER_PHOTON_URL", "ftp://photon.test/api");

    const response = await GET();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      status: "ok",
      db: "ok",
      safetyFacilities: { source: "sample", status: "ok" },
      geocoder: { source: "photon", status: "error" },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps database failures unhealthy while reporting facility source health", async () => {
    queryRawMock.mockRejectedValue(new Error("database unavailable"));
    vi.stubEnv("SAFETY_FACILITIES_OVERPASS_URL", "https://overpass.test/api/interpreter");

    const response = await GET();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      status: "ok",
      db: "error",
      safetyFacilities: { source: "overpass", status: "configured" },
      geocoder: { source: "sample", status: "ok" },
    });
  });
});
