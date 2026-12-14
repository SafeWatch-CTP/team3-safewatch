import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { authMock } = vi.hoisted(() => ({ authMock: vi.fn() }));
const fetchMock = vi.fn<typeof fetch>();
const OVERPASS_URL = "SAFETY_FACILITIES_OVERPASS_URL";

vi.mock("../../packages/auth/src/auth", () => ({ auth: authMock }));

describe("GET /api/v1/safety-facilities/nearby", () => {
  let GET: () => Promise<Response>;
  let clearCache: () => void;

  beforeAll(async () => {
    GET = (await import("../../apps/web/app/api/v1/safety-facilities/nearby/route")).GET;
    clearCache = (await import("../../packages/services/src/openstreetmap")).clearSafetyFacilitiesCache;
  });

  beforeEach(() => {
    fetchMock.mockReset();
    clearCache();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv(OVERPASS_URL, "https://overpass.test/api/interpreter");
    authMock.mockReset();
    authMock.mockResolvedValue({ user: { phoneNumber: "+15550000001", id: "current-user" } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("returns city facilities without needing a saved location", async () => {
    fetchMock.mockResolvedValue(
      Response.json({
        elements: [
          {
            type: "node",
            id: 1,
            lat: 40.713,
            lon: -74.006,
            tags: { amenity: "police", name: "Central Precinct" },
          },
        ],
      })
    );

    const response = await GET();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      source: "overpass",
      facilities: [
        {
          id: "node/1",
          kind: "POLICE",
          name: "Central Precinct",
          address: null,
          latitude: 40.713,
          longitude: -74.006,
        },
      ],
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("uses the bundled sample when no Overpass endpoint is configured", async () => {
    vi.stubEnv(OVERPASS_URL, "");

    const response = await GET();

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.source).toBe("sample");
    // Spread across the five boroughs rather than a handful of blocks, so
    // the demo looks like a city (nearby-emergency-services.md).
    expect(body.facilities.length).toBeGreaterThan(3);
    const latitudes = body.facilities.map((facility: { latitude: number }) => facility.latitude);
    expect(Math.max(...latitudes) - Math.min(...latitudes)).toBeGreaterThan(0.1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("requires a session before querying the provider", async () => {
    authMock.mockResolvedValueOnce(null);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const response = await GET();

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({
        error: { code: "UNAUTHORIZED", message: "Authentication is required." },
      });
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });

  it("returns a generic error when the provider fails", async () => {
    fetchMock.mockResolvedValue(new Response("provider details", { status: 400 }));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const response = await GET();

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({
        error: { code: "INTERNAL_ERROR", message: "Something went wrong." },
      });
    } finally {
      logged.mockRestore();
    }
  });
});
