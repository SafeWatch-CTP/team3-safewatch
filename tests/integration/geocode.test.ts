import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { authMock } = vi.hoisted(() => ({ authMock: vi.fn() }));
const fetchMock = vi.fn<typeof fetch>();
const PHOTON_URL = "GEOCODER_PHOTON_URL";

vi.mock("../../packages/auth/src/auth", () => ({ auth: authMock }));

function lookup(params: Record<string, string> = {}) {
  const url = new URL("http://localhost/api/v1/geocode");
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return new Request(url);
}

function feature(properties: Record<string, unknown>, lon: number, lat: number) {
  return { type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties };
}

const EMPIRE_STATE = feature(
  {
    name: "Empire State Building",
    housenumber: "350",
    street: "5th Avenue",
    city: "New York",
    state: "New York",
    postcode: "10118",
    countrycode: "US",
  },
  -73.9856546,
  40.7484284
);
const FIFTH_AVENUE_HOUSE = feature(
  { housenumber: "350", street: "5th Avenue", city: "Brooklyn", state: "New York", countrycode: "US" },
  -73.98,
  40.67
);
const ABROAD = feature({ name: "350 Fifth", city: "Toronto", countrycode: "CA" }, -79.38, 43.65);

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
    vi.stubEnv(PHOTON_URL, "");
    authMock.mockReset();
    authMock.mockResolvedValue({ user: { phoneNumber: "+15550000001", id: "current-user" } });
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
    vi.stubEnv(PHOTON_URL, "https://photon.test/api");

    const response = await GET(lookup({ q: "350 5th Ave" }));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: { code: "UNAUTHORIZED", message: "Authentication is required." },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["too short", { q: "ab" }, "Enter at least 3 characters of the address."],
    ["short once trimmed", { q: "   ab   " }, "Enter at least 3 characters of the address."],
    ["missing", {}, "Enter an address."],
    ["too long", { q: "x".repeat(201) }, "Keep the address under 200 characters."],
    ["half a bias point", { q: "350 5th", lat: "40.7" }, "Send lat and lon together, or neither."],
    ["a non-numeric bias", { q: "350 5th", lat: "north", lon: "-74" }, "lat must be a number between -90 and 90."],
    ["an empty bias", { q: "350 5th", lat: "", lon: "-74" }, "lat must be a number between -90 and 90."],
    ["an out-of-range bias", { q: "350 5th", lat: "40", lon: "200" }, "lon must be a number between -180 and 180."],
  ])("rejects a query that is %s", async (_name, params, message) => {
    vi.stubEnv(PHOTON_URL, "https://photon.test/api");

    const response = await GET(lookup(params));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: "VALIDATION_ERROR", message } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  describe("with the local fixture", () => {
    it.each(["emp", "Empire State Building", "350 Fifth Avenue, New York, NY 10118", "  EMPIRE state "])(
      "suggests the Empire State Building for %j without touching the network",
      async (q) => {
        const response = await GET(lookup({ q }));

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
          source: "sample",
          results: [
            {
              label: "Empire State Building, 350 5th Avenue, New York, NY 10118",
              latitude: 40.7484,
              longitude: -73.9857,
            },
          ],
        });
        expect(fetchMock).not.toHaveBeenCalled();
      }
    );

    it("suggests every entry whose name starts with the text", async () => {
      const response = await GET(lookup({ q: "city" }));

      const labels = (await response.json()).results.map((result: { label: string }) => result.label);
      expect(labels).toEqual([
        "New York City Hall, City Hall Park, New York, NY 10007",
        "The City College of New York, 160 Convent Avenue, New York, NY 10031",
      ]);
    });

    it("returns an empty list when nothing matches", async () => {
      const response = await GET(lookup({ q: "zzzz nowhere" }));

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ source: "sample", results: [] });
    });
  });

  describe("with Photon configured", () => {
    beforeEach(() => {
      vi.stubEnv(PHOTON_URL, "https://photon.test/api");
    });

    it("returns US results as labels, best first, and asks for US places near the rounded bias", async () => {
      fetchMock.mockResolvedValue(
        Response.json({ type: "FeatureCollection", features: [EMPIRE_STATE, ABROAD, FIFTH_AVENUE_HOUSE] })
      );

      const response = await GET(lookup({ q: "350 5th", lat: "40.71283", lon: "-74.00601" }));

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        source: "photon",
        results: [
          {
            label: "Empire State Building, 350 5th Avenue, New York, New York 10118",
            latitude: 40.7484284,
            longitude: -73.9856546,
          },
          { label: "350 5th Avenue, Brooklyn, New York", latitude: 40.67, longitude: -73.98 },
        ],
      });
      expect(fetchMock).toHaveBeenCalledOnce();
      const [url, init] = fetchMock.mock.calls[0]!;
      const sent = new URL(String(url));
      expect(sent.origin + sent.pathname).toBe("https://photon.test/api");
      expect(Object.fromEntries(sent.searchParams)).toEqual({
        q: "350 5th",
        limit: "10",
        lang: "en",
        countrycode: "US",
        lat: "40.7",
        lon: "-74",
      });
      expect(new Headers(init?.headers).get("User-Agent")).toMatch(/^SafeWatch\//);
    });

    it("names the NYC borough in place of the city, and leaves other cities alone", async () => {
      fetchMock.mockResolvedValue(
        Response.json({
          features: [
            feature(
              { housenumber: "350", street: "5th Avenue", city: "New York", district: "Manhattan", state: "New York", countrycode: "US" },
              -73.98,
              40.75
            ),
            feature(
              { name: "Yankee Stadium", city: "New York", district: "The Bronx", state: "New York", countrycode: "US" },
              -73.93,
              40.83
            ),
            // A district that isn't a borough doesn't replace the city.
            feature(
              { housenumber: "350", street: "5th Avenue", city: "Pittsburgh", district: "Downtown", state: "Pennsylvania", countrycode: "US" },
              -80,
              40.44
            ),
          ],
        })
      );

      const response = await GET(lookup({ q: "350 5th" }));

      const labels = (await response.json()).results.map((result: { label: string }) => result.label);
      expect(labels).toEqual([
        "350 5th Avenue, Manhattan, New York",
        "Yankee Stadium, The Bronx, New York",
        "350 5th Avenue, Pittsburgh, Pennsylvania",
      ]);
    });

    it("returns at most 5 results", async () => {
      const many = Array.from({ length: 8 }, (_, i) =>
        feature({ housenumber: String(i + 1), street: "Broadway", countrycode: "US" }, -74, 40.7)
      );
      fetchMock.mockResolvedValue(Response.json({ features: many }));

      const response = await GET(lookup({ q: "broadway" }));

      expect((await response.json()).results).toHaveLength(5);
    });

    it("returns an empty list when the provider finds nothing", async () => {
      fetchMock.mockResolvedValue(Response.json({ type: "FeatureCollection", features: [] }));

      const response = await GET(lookup({ q: "zzzz nowhere" }));

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ source: "photon", results: [] });
    });

    it.each([
      ["an error status", () => Promise.resolve(new Response("provider details", { status: 503 }))],
      ["a network failure", () => Promise.reject(new TypeError("provider details"))],
      ["a malformed body", () => Promise.resolve(Response.json({ provider: "details" }))],
    ])("returns a generic 500 on %s", async (_name, impl) => {
      fetchMock.mockImplementation(impl);

      const response = await GET(lookup({ q: "350 5th Ave" }));

      expect(response.status).toBe(500);
      const body = await response.json();
      expect(body.error.code).toBe("INTERNAL_ERROR");
      expect(JSON.stringify(body)).not.toContain("provider details");
    });

    it("answers a repeated lookup from the cache, empty results included", async () => {
      fetchMock.mockImplementation(async () => Response.json({ features: [] }));

      await GET(lookup({ q: "350 5th Ave" }));
      const repeat = await GET(lookup({ q: "  350 5TH ave " }));

      expect(repeat.status).toBe(200);
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    it("caches per bias area", async () => {
      fetchMock.mockImplementation(async () => Response.json({ features: [EMPIRE_STATE] }));

      await GET(lookup({ q: "350 5th", lat: "40.71", lon: "-74.01" }));
      await GET(lookup({ q: "350 5th", lat: "40.69", lon: "-73.99" })); // same rounded area
      await GET(lookup({ q: "350 5th", lat: "34.05", lon: "-118.24" }));

      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    describe("Queens house numbers typed without the hyphen", () => {
      const QUEENS_HOUSE = feature(
        { housenumber: "71 09", street: "Park Avenue", city: "New York", state: "New York", postcode: "11365", countrycode: "US" },
        -73.79,
        40.73
      );
      const QUEENS_NEIGHBOR = feature(
        { housenumber: "71 11", street: "Park Avenue", city: "New York", state: "New York", countrycode: "US" },
        -73.79,
        40.731
      );
      const PHILADELPHIA = feature(
        { housenumber: "7109", street: "Cedar Park Avenue", city: "Philadelphia", state: "Pennsylvania", countrycode: "US" },
        -75.16,
        40.06
      );
      const STREET_ONLY = feature(
        { name: "Park Avenue", city: "New York", state: "New York", countrycode: "US" },
        -73.97,
        40.76
      );

      function respondByQuery(byQuery: Record<string, unknown[]>) {
        fetchMock.mockImplementation(async (url) => {
          const q = new URL(String(url)).searchParams.get("q")!;
          return Response.json({ features: byQuery[q] ?? [] });
        });
      }

      function sentQueries() {
        return fetchMock.mock.calls.map(([url]) => new URL(String(url)).searchParams.get("q"));
      }

      it("also searches the hyphenated form and ranks exact house numbers first", async () => {
        respondByQuery({
          "7109 park ave": [STREET_ONLY, PHILADELPHIA],
          "71-09 park ave": [QUEENS_NEIGHBOR, QUEENS_HOUSE],
        });

        const response = await GET(lookup({ q: "7109 park ave" }));

        expect(response.status).toBe(200);
        const labels = (await response.json()).results.map((result: { label: string }) => result.label);
        expect(labels).toEqual([
          "71-09 Park Avenue, New York, New York 11365",
          "7109 Cedar Park Avenue, Philadelphia, Pennsylvania",
          "Park Avenue, New York, New York",
          "71-11 Park Avenue, New York, New York",
        ]);
        expect(sentQueries().sort()).toEqual(["71-09 park ave", "7109 park ave"]);
      });

      it("splits a 5-digit number before its last two digits", async () => {
        respondByQuery({});

        await GET(lookup({ q: "19509 69th ave" }));

        expect(sentQueries().sort()).toEqual(["195-09 69th ave", "19509 69th ave"]);
      });

      it.each(["71-09 park ave", "350 5th ave", "7109", "123456 main st"])(
        "makes one request for %j",
        async (q) => {
          respondByQuery({});

          await GET(lookup({ q }));

          expect(sentQueries()).toEqual([q]);
        }
      );

      it("fails the lookup when the hyphenated search fails", async () => {
        fetchMock.mockImplementation(async (url) =>
          new URL(String(url)).searchParams.get("q")!.includes("-")
            ? new Response("provider details", { status: 503 })
            : Response.json({ features: [PHILADELPHIA] })
        );

        const response = await GET(lookup({ q: "7109 park ave" }));

        expect(response.status).toBe(500);
      });
    });

    // Calls the seam directly: the route's session check does a dynamic
    // import, which doesn't settle under fake timers.
    it("spaces provider requests at least 200 ms apart", async () => {
      const { searchAddresses } = await import("../../packages/services/src/geocode");
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      fetchMock.mockImplementation(async () => Response.json({ features: [EMPIRE_STATE] }));

      const first = searchAddresses("first address");
      const second = searchAddresses("second address");

      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(199);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await expect(first).resolves.toMatchObject({ source: "photon" });
      await expect(second).resolves.toMatchObject({ source: "photon" });
    });
  });
});
