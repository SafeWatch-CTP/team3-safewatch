import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearSafetyFacilitiesCache,
  findCitySafetyFacilities,
  safetyFacilitiesHealth,
} from "../src/openstreetmap";

const OVERPASS_URL = "SAFETY_FACILITIES_OVERPASS_URL";
const fetchMock = vi.fn<typeof fetch>();

describe("findCitySafetyFacilities", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    clearSafetyFacilitiesCache();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv(OVERPASS_URL, "https://overpass.test/api/interpreter");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("queries the city bounding box and returns every valid result ordered by type and name", async () => {
    fetchMock.mockResolvedValue(
      Response.json({
        elements: [
          {
            type: "way",
            id: 2,
            center: { lat: 40.78, lon: -73.95 },
            tags: { amenity: "hospital", emergency: "yes", name: "City Hospital" },
          },
          {
            type: "node",
            id: 3,
            lat: 40.75,
            lon: -73.99,
            tags: { amenity: "police", name: "Zeta Precinct" },
          },
          {
            type: "node",
            id: 1,
            lat: 40.711,
            lon: -74.006,
            tags: {
              amenity: "police",
              name: "Alpha Precinct",
              "addr:housenumber": "10",
              "addr:street": "Main Street",
              "addr:city": "New York",
            },
          },
          { type: "node", id: 4, lat: 40.72, lon: -74.0, tags: { amenity: "fire_station" } },
          {
            type: "node",
            id: 5,
            lat: 40.713,
            lon: -74.006,
            tags: { amenity: "hospital", emergency: "no", name: "No emergency care" },
          },
          { type: "node", id: 6, lat: 41.2, lon: -73.75, tags: { amenity: "police" } },
        ],
      })
    );

    const result = await findCitySafetyFacilities();

    expect(result.source).toBe("overpass");
    expect(result.facilities.map(({ id }) => id)).toEqual([
      "node/1",
      "node/3",
      "node/4",
      "way/2",
    ]);
    expect(result.facilities[0]).toMatchObject({ address: "10 Main Street, New York" });

    const request = fetchMock.mock.calls[0]?.[1];
    expect(request?.method).toBe("POST");
    expect(request?.signal).toBeInstanceOf(AbortSignal);
    if (request?.body instanceof URLSearchParams) {
      const query = request.body.get("data") ?? "";
      expect(query).toContain('nwr(40.47,-74.3,40.95,-73.68)["amenity"="police"]');
      expect(query).toContain('["amenity"="fire_station"]');
      expect(query).toContain('["healthcare"="emergency_ward"]');
    } else {
      throw new Error("Expected a form-encoded request body.");
    }
  });

  it("returns more than 50 results", async () => {
    fetchMock.mockResolvedValue(
      Response.json({
        elements: Array.from({ length: 120 }, (_, index) => ({
          type: "node",
          id: index + 1,
          lat: 40.72 + index * 0.0001,
          lon: -74.0,
          tags: { amenity: "police", name: `Precinct ${index + 1}` },
        })),
      })
    );

    expect((await findCitySafetyFacilities()).facilities).toHaveLength(120);
  });

  it("retries a busy provider, then succeeds", async () => {
    vi.useFakeTimers();
    try {
      fetchMock
        .mockResolvedValueOnce(new Response("busy", { status: 502 }))
        .mockResolvedValueOnce(Response.json({ elements: [] }));

      const pending = findCitySafetyFacilities();
      await vi.advanceTimersByTimeAsync(10_000);

      expect((await pending).facilities).toEqual([]);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives up after repeated busy responses and does not cache the failure", async () => {
    vi.useFakeTimers();
    try {
      fetchMock.mockResolvedValue(new Response("busy", { status: 502 }));

      const pending = findCitySafetyFacilities();
      const rejection = expect(pending).rejects.toThrow(
        "OpenStreetMap request failed with status 502."
      );
      await vi.advanceTimersByTimeAsync(30_000);
      await rejection;
      expect(fetchMock).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }

    fetchMock.mockReset();
    fetchMock.mockResolvedValue(
      Response.json({
        elements: [{ type: "node", id: 1, lat: 40.72, lon: -74.0, tags: { amenity: "police" } }],
      })
    );
    await findCitySafetyFacilities();
    await findCitySafetyFacilities();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not retry a non-transient provider error", async () => {
    fetchMock.mockResolvedValue(new Response("bad query", { status: 400 }));
    await expect(findCitySafetyFacilities()).rejects.toThrow(
      "OpenStreetMap request failed with status 400."
    );
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("caches a successful provider result", async () => {
    fetchMock.mockResolvedValue(
      Response.json({
        elements: [{ type: "node", id: 1, lat: 40.72, lon: -74.0, tags: { amenity: "police" } }],
      })
    );
    await findCitySafetyFacilities();
    await findCitySafetyFacilities();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("uses the bundled fictional sample without making a provider request", async () => {
    vi.stubEnv(OVERPASS_URL, "");

    const result = await findCitySafetyFacilities();

    expect(result.source).toBe("sample");
    expect(result.facilities.length).toBeGreaterThan(3);
    // Each type is represented, and in more than one place.
    for (const kind of ["POLICE", "FIRE_STATION", "EMERGENCY_DEPARTMENT"]) {
      expect(result.facilities.filter((facility) => facility.kind === kind).length)
        .toBeGreaterThan(1);
    }
    // Every entry is inside the served area, so none is silently dropped.
    for (const { latitude, longitude } of result.facilities) {
      expect(latitude).toBeGreaterThanOrEqual(40.47);
      expect(latitude).toBeLessThanOrEqual(40.95);
      expect(longitude).toBeGreaterThanOrEqual(-74.3);
      expect(longitude).toBeLessThanOrEqual(-73.68);
    }
    // The fixture must never read as a real emergency destination.
    for (const { name } of result.facilities) {
      expect(name).toMatch(/Demo/);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports selected source health without contacting the provider", () => {
    expect(safetyFacilitiesHealth()).toEqual({ source: "overpass", status: "configured" });
    vi.stubEnv(OVERPASS_URL, "");
    expect(safetyFacilitiesHealth()).toEqual({ source: "sample", status: "ok" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("marks an invalid configured endpoint unhealthy and surfaces it on lookup", async () => {
    vi.stubEnv(OVERPASS_URL, "file:///tmp/overpass");

    expect(safetyFacilitiesHealth()).toEqual({ source: "overpass", status: "error" });
    await expect(findCitySafetyFacilities()).rejects.toThrow(
      `${OVERPASS_URL} must use HTTP or HTTPS.`
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("surfaces an invalid provider response", async () => {
    fetchMock.mockResolvedValue(Response.json({ elements: "invalid" }));
    await expect(findCitySafetyFacilities()).rejects.toThrow(
      "OpenStreetMap returned an invalid response."
    );
  });
});
