import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { authMock } = vi.hoisted(() => ({ authMock: vi.fn() }));
const fetchMock = vi.fn<typeof fetch>();
const NOMINATIM_URL = "GEOCODER_NOMINATIM_URL";

vi.mock("../../packages/auth/src/auth", () => ({ auth: authMock }));

function lookup(q?: string) {
  const url = new URL("http://localhost/api/v1/geocode");
  if (q !== undefined) url.searchParams.set("q", q);
  return new Request(url);
}

const EMPIRE_STATE = {
  lat: "40.7484284",
  lon: "-73.9856546",
  display_name: "Empire State Building, 350, 5th Avenue, Manhattan, New York, 10118, United States",
};

describe("GET /api/v1/geocode", () => {
  let GET: (request: Request) => Promise<Response>;
  let resetGeocoder: () => void;

  beforeAll(async () => {
    GET = (await import("../../apps/web/app/api/v1/geocode/route")).GET;
    resetGeocoder = (await import("../../packages/services/src/geocode")).resetGeocoder;
  });

  beforeEach(() => {
    fetchMock.mockReset();
    resetGeocoder();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv(NOMINATIM_URL, "");
    authMock.mockReset();
    authMock.mockResolvedValue({ user: { id: "current-user" } });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("requires a session before looking anything up", async () => {
    authMock.mockResolvedValueOnce(null);
    vi.stubEnv(NOMINATIM_URL, "https://nominatim.test/search");

    const response = await GET(lookup("350 5th Ave, New York"));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: { code: "UNAUTHORIZED", message: "Authentication is required." },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["too short", "ab", "Enter at least 3 characters of the address."],
    ["only spaces around a short query", "   ab   ", "Enter at least 3 characters of the address."],
    ["missing", undefined, "Enter an address."],
    ["too long", "x".repeat(201), "Keep the address under 200 characters."],
  ])("rejects a query that is %s", async (_name, q, message) => {
    vi.stubEnv(NOMINATIM_URL, "https://nominatim.test/search");

    const response = await GET(lookup(q));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: "VALIDATION_ERROR", message } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  describe("with the local fixture", () => {
    it.each(["Empire State Building", "350 Fifth Avenue, New York, NY 10118", "  empire STATE building "])(
      "matches %j without touching the network",
      async (q) => {
        const response = await GET(lookup(q));

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
          source: "sample",
          label: "Empire State Building, 350 5th Avenue, New York, NY 10118",
          latitude: 40.7484,
          longitude: -73.9857,
        });
        expect(fetchMock).not.toHaveBeenCalled();
      }
    );

    it("returns 404 with a demo hint when nothing matches", async () => {
      const response = await GET(lookup("zzzz nowhere"));

      expect(response.status).toBe(404);
      const body = await response.json();
      expect(body.error.code).toBe("NOT_FOUND");
      expect(body.error.message).toMatch(/^No match for that address\. This demo lookup/);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("with Nominatim configured", () => {
    beforeEach(() => {
      vi.stubEnv(NOMINATIM_URL, "https://nominatim.test/search");
    });

    it("returns the provider's first match and identifies itself", async () => {
      fetchMock.mockResolvedValue(Response.json([EMPIRE_STATE]));

      const response = await GET(lookup("350 5th Ave, New York"));

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        source: "nominatim",
        label: EMPIRE_STATE.display_name,
        latitude: 40.7484284,
        longitude: -73.9856546,
      });
      expect(fetchMock).toHaveBeenCalledOnce();
      const [url, init] = fetchMock.mock.calls[0]!;
      const sent = new URL(String(url));
      expect(sent.origin + sent.pathname).toBe("https://nominatim.test/search");
      expect(Object.fromEntries(sent.searchParams)).toEqual({
        q: "350 5th Ave, New York",
        format: "jsonv2",
        limit: "1",
        countrycodes: "us",
      });
      expect(new Headers(init?.headers).get("User-Agent")).toMatch(/^SafeWatch\//);
    });

    it("returns 404 when the provider finds nothing", async () => {
      fetchMock.mockResolvedValue(Response.json([]));

      const response = await GET(lookup("zzzz nowhere"));

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({
        error: { code: "NOT_FOUND", message: "No match for that address." },
      });
    });

    it.each([
      ["an error status", () => Promise.resolve(new Response("provider details", { status: 503 }))],
      ["a network failure", () => Promise.reject(new TypeError("provider details"))],
      ["a malformed body", () => Promise.resolve(Response.json({ provider: "details" }))],
    ])("returns a generic 500 on %s", async (_name, impl) => {
      fetchMock.mockImplementation(impl);

      const response = await GET(lookup("350 5th Ave, New York"));

      expect(response.status).toBe(500);
      const body = await response.json();
      expect(body.error.code).toBe("INTERNAL_ERROR");
      expect(JSON.stringify(body)).not.toContain("provider details");
    });

    it("answers a repeated lookup from the cache", async () => {
      fetchMock.mockResolvedValue(Response.json([EMPIRE_STATE]));

      await GET(lookup("350 5th Ave, New York"));
      const repeat = await GET(lookup("  350 5th ave,   new york "));

      expect(repeat.status).toBe(200);
      expect((await repeat.json()).label).toBe(EMPIRE_STATE.display_name);
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    it("caches a miss too", async () => {
      fetchMock.mockResolvedValue(Response.json([]));

      await GET(lookup("zzzz nowhere"));
      const repeat = await GET(lookup("zzzz nowhere"));

      expect(repeat.status).toBe(404);
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    // Calls the seam directly: the route's session check does a dynamic
    // import, which doesn't settle under fake timers.
    it("spaces provider requests at least a second apart", async () => {
      const { geocodeAddress } = await import("../../packages/services/src/geocode");
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      fetchMock.mockImplementation(async () => Response.json([EMPIRE_STATE]));

      const first = geocodeAddress("first address");
      const second = geocodeAddress("second address");

      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(999);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await expect(first).resolves.toMatchObject({ source: "nominatim" });
      await expect(second).resolves.toMatchObject({ source: "nominatim" });
    });
  });
});
