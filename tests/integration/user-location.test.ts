import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { authMock } = vi.hoisted(() => ({ authMock: vi.fn() }));
vi.mock("../../packages/auth/src/auth", () => ({
  auth: authMock,
}));

// Upstash has no local stand-in (ADR-0012), so @project/redis is replaced with
// an in-memory fake: one location per user, like GEOADD on a single key.
const store = vi.hoisted(() => ({
  locations: new Map<string, { latitude: number; longitude: number }>(),
  fail: false,
}));

// Mocked by file path: the root has no @project/redis dependency, so the bare
// specifier would not resolve to the module the domain package imports.
vi.mock("../../packages/redis/src/index.ts", () => ({
  updateUserLocation: async ({ userId, latitude, longitude }: any) => {
    if (store.fail) throw new Error("upstash: connection refused at https://secret.upstash.io");
    store.locations.set(userId, { latitude, longitude });
    return 1;
  },
  getUserLocation: async (userId: string) => {
    if (store.fail) throw new Error("upstash: connection refused at https://secret.upstash.io");
    return store.locations.get(userId) ?? null;
  },
  getIncidentIdsInRadius: async () => [],
}));

describe("user location", () => {
  let PUT: any;

  const put = (body: unknown) =>
    PUT(
      new Request("http://localhost/api/v1/location", {
        method: "PUT",
        headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
        body: typeof body === "string" ? body : JSON.stringify(body),
      })
    );

  beforeAll(async () => {
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;

    PUT = (await import("../../apps/web/app/api/v1/location/route")).PUT;
  });

  beforeEach(() => {
    store.locations.clear();
    store.fail = false;
    authMock.mockReset();
    authMock.mockResolvedValue({ user: { phoneNumber: "+15550000001", id: "location-user" } });
  });

  it("requires a session and stores no location when signed out", async () => {
    authMock.mockResolvedValueOnce(null);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await put({ latitude: 40.7128, longitude: -74.006 });

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({
        error: { code: "UNAUTHORIZED", message: "Authentication is required." },
      });
      expect(store.locations.size).toBe(0);
    } finally {
      logged.mockRestore();
    }
  });

  it("stores the current user's coordinates and returns them", async () => {
    const response = await put({ latitude: 40.7128, longitude: -74.006 });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ latitude: 40.7128, longitude: -74.006 });
    expect(store.locations.get("location-user")).toEqual({ latitude: 40.7128, longitude: -74.006 });
  });

  it("accepts the inclusive boundaries", async () => {
    const response = await put({ latitude: 85.05, longitude: -180 });

    expect(response.status).toBe(200);
    expect(store.locations.get("location-user")).toEqual({ latitude: 85.05, longitude: -180 });
  });

  // The real store (Redis GEOADD) rejects these, which used to surface as a 500.
  it.each([90, -85.06])("rejects latitude %s, beyond the geo index's range, with 400", async (latitude) => {
    const response = await put({ latitude, longitude: 0 });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "VALIDATION_ERROR", message: "Latitude must be between -85.05 and 85.05." },
    });
    expect(store.locations.size).toBe(0);
  });

  it("replaces the previous location", async () => {
    await put({ latitude: 1, longitude: 1 });
    await put({ latitude: 2, longitude: 2 });

    expect(store.locations.size).toBe(1);
    expect(store.locations.get("location-user")).toEqual({ latitude: 2, longitude: 2 });
  });

  it.each([
    ["latitude above 90", { latitude: 91, longitude: 0 }],
    ["longitude below -180", { latitude: 0, longitude: -180.5 }],
    ["string coordinates", { latitude: "40.7", longitude: 0 }],
    ["missing longitude", { latitude: 40.7 }],
  ])("rejects %s with 400 and stores nothing", async (_, body) => {
    const response = await put(body);

    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("VALIDATION_ERROR");
    expect(store.locations.size).toBe(0);
  });

  it("rejects a malformed JSON body with 400", async () => {
    const response = await put("{bad");

    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("VALIDATION_ERROR");
  });

  it("returns a generic 500 when the store fails, without leaking the error", async () => {
    store.fail = true;
    vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await put({ latitude: 40.7128, longitude: -74.006 });
    const payload = await response.json();

    expect(response.status).toBe(500);
    expect(payload).toEqual({ error: { code: "INTERNAL_ERROR", message: "Something went wrong." } });
    expect(JSON.stringify(payload)).not.toContain("upstash");
  });
});

// The home map's pin reads the saved point on the server:
// docs/specs/location/location-on-map.md.
describe("the saved location the map pins", () => {
  let getSavedLocation: (userId: string) => Promise<{ latitude: number; longitude: number } | null>;

  beforeAll(async () => {
    getSavedLocation = (await import("../../packages/domain/src/queries/location")).getSavedLocation;
  });

  beforeEach(() => {
    store.locations.clear();
    store.fail = false;
  });

  it("returns the point this user saved, and only theirs", async () => {
    store.locations.set("pin-user", { latitude: 40.7128, longitude: -74.006 });
    store.locations.set("other-user", { latitude: 34.05, longitude: -118.24 });

    expect(await getSavedLocation("pin-user")).toEqual({ latitude: 40.7128, longitude: -74.006 });
  });

  it("returns null when the user has saved nothing, so the map draws no pin", async () => {
    expect(await getSavedLocation("pin-user")).toBeNull();
  });

  it("returns null rather than throwing when the store is unreachable", async () => {
    store.fail = true;

    await expect(getSavedLocation("pin-user")).resolves.toBeNull();
  });
});
