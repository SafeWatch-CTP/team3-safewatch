import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { vapidKeys } from "../support/vapid";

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
    vi.stubEnv("WEB_PUSH_PUBLIC_KEY", "");
    vi.stubEnv("WEB_PUSH_PRIVATE_KEY", "");
    vi.stubEnv("WEB_PUSH_SUBJECT", "");
    vi.stubEnv("SMTP_URL", "");
    vi.stubEnv("EMAIL_FROM", "");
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
      push: { source: "off", status: "ok" },
      email: { source: "off", status: "ok" },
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
      push: { source: "off", status: "ok" },
      email: { source: "off", status: "ok" },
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
      push: { source: "off", status: "ok" },
      email: { source: "off", status: "ok" },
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
      push: { source: "off", status: "ok" },
      email: { source: "off", status: "ok"},
    });
  });

  it("reports configured Web Push without contacting a push service", async () => {
    const keys = vapidKeys();
    vi.stubEnv("WEB_PUSH_PUBLIC_KEY", keys.publicKey);
    vi.stubEnv("WEB_PUSH_PRIVATE_KEY", keys.privateKey);
    vi.stubEnv("WEB_PUSH_SUBJECT", "mailto:alerts@safewatch.test");

    const response = await GET();

    expect(response.status).toBe(200);
    expect((await response.json()).push).toEqual({ source: "web-push", status: "configured" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["only the public key is set", { WEB_PUSH_PRIVATE_KEY: "", WEB_PUSH_SUBJECT: "" }],
    ["the private key is not a P-256 key", { WEB_PUSH_PRIVATE_KEY: "bm90LWEta2V5" }],
    ["the subject is not mailto: or https:", { WEB_PUSH_SUBJECT: "ops@safewatch.test" }],
    ["the two keys are not one pair", { WEB_PUSH_PUBLIC_KEY: vapidKeys().publicKey }],
  ])("does not report ready when %s", async (_case, overrides: Record<string, string>) => {
    const keys = vapidKeys();
    const env: Record<string, string> = {
      WEB_PUSH_PUBLIC_KEY: keys.publicKey,
      WEB_PUSH_PRIVATE_KEY: keys.privateKey,
      WEB_PUSH_SUBJECT: "mailto:alerts@safewatch.test",
    };
    for (const [name, value] of Object.entries({ ...env, ...overrides })) vi.stubEnv(name, value);

    const response = await GET();

    expect(response.status).toBe(503);
    expect((await response.json()).push).toEqual({ source: "web-push", status: "error" });
  });
});
