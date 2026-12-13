import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../packages/redis/src/index", () => ({
  indexIncident: vi.fn(async () => {}),
  removeIncident: vi.fn(async () => {}),
}));

// Public feed ingestion: docs/specs/incidents/public-feed-ingestion.md
describe("public feed ingestion", () => {
  let prisma: any;
  let fetchNwsRecords: any;
  let parse311: any;
  let parseMtaRecords: any;
  let runIngestRound: any;
  let indexIncident: any;

  const zoneUrl = "https://api.weather.gov/zones/county/NYC105";
  const zoneGeometry = {
    geometry: {
      type: "Polygon",
      coordinates: [[[-75, 41], [-74, 41], [-74, 42], [-75, 42], [-75, 41]]],
    },
  };
  const alert = (id: string, severity: string, extra: Record<string, unknown> = {}) => ({
    geometry: null,
    properties: {
      id,
      event: "Flood Warning",
      headline: "Flood Warning issued",
      description: "* WHAT...Minor flooding of the Hudson.\n* WHERE...Sullivan County.",
      severity,
      sent: "2026-10-29T15:13:00-04:00",
      affectedZones: [zoneUrl],
      ...extra,
    },
  });
  const nwsGet = (features: unknown[]) => async (url: string) =>
    url === zoneUrl ? zoneGeometry : { features };

  const row = (key: string, type: string, extra: Record<string, unknown> = {}) => ({
    unique_key: key,
    complaint_type: type,
    descriptor: "Detail",
    created_date: "2026-10-28T02:05:57.000",
    latitude: "40.70",
    longitude: "-74.00",
    status: "Open",
    ...extra,
  });

  // The fixture rows were created at 2026-10-28T06:05:57Z, so a round run at
  // this instant still has them inside the 311 window.
  const NOW = new Date("2026-10-28T12:00:00Z");
  const HOUR_MS = 3_600_000;
  const round = (sources: unknown, now: Date = NOW) => runIngestRound(sources, undefined, now);
  const seed = (externalId: string, source: string, createdAt: Date, extra: Record<string, unknown> = {}) =>
    prisma.incident.create({
      data: { externalId, source, createdAt, title: "Seeded", category: "OTHER", severity: "LOW", latitude: 40.7, longitude: -74, ...extra },
    });
  const statusById = async () =>
    Object.fromEntries((await prisma.incident.findMany()).map((i: any) => [i.externalId, i.status]));

  beforeAll(async () => {
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;
    prisma = (await import("@project/db")).prisma;
    ({ fetchNwsRecords } = await import("../../apps/worker/src/ingest/nws"));
    ({ parse311 } = await import("../../apps/worker/src/ingest/nyc311"));
    ({ parseMtaRecords } = await import("../../apps/worker/src/ingest/mta"));
    ({ runIngestRound } = await import("../../apps/worker/src/ingest/run"));
    ({ indexIncident } = await import("../../packages/redis/src/index"));
  });

  beforeEach(async () => {
    await prisma.incident.deleteMany();
    indexIncident.mockClear();
  });

  it("falls back to the headline for an alert with no description", async () => {
    const [rec] = await fetchNwsRecords(
      nwsGet([alert("a9", "Severe", { description: undefined })]),
    );

    expect(rec.description).toBe("Flood Warning issued");
  });

  it("maps an NWS alert: severity, category, zone-centre pin, sent time", async () => {
    const [rec] = await fetchNwsRecords(nwsGet([alert("a1", "Severe")]));
    expect(rec).toMatchObject({
      externalId: "nws:a1",
      source: "nws",
      title: "Flood Warning",
      // The headline is only the issue and expiry times, so the alert's own
      // description wins when it has one.
      description: "* WHAT...Minor flooding of the Hudson.\n* WHERE...Sullivan County.",
      category: "SEVERE_WEATHER",
      severity: "HIGH",
      latitude: 41.5,
      longitude: -74.5,
    });
    expect(rec.createdAt.toISOString()).toBe("2026-10-29T19:13:00.000Z");
  });

  it.each([
    ["Extreme", "CRITICAL"],
    ["Severe", "HIGH"],
    ["Moderate", "MEDIUM"],
    ["Minor", "LOW"],
    ["Unknown", "LOW"],
  ])("NWS severity %s → %s", async (nws, ours) => {
    const [rec] = await fetchNwsRecords(nwsGet([alert("s", nws)]));
    expect(rec.severity).toBe(ours);
  });

  it("skips an NWS alert whose location cannot be resolved", async () => {
    const emptyZone = "https://api.weather.gov/zones/county/NYC999";
    const recs = await fetchNwsRecords(async (url: string) =>
      url === emptyZone ? { geometry: null } : { features: [alert("x", "Severe", { affectedZones: [emptyZone] })] },
    );
    expect(recs).toEqual([]);
  });

  it("ingests only allow-listed 311 types with coordinates", () => {
    const recs = parse311([
      row("1", "Traffic Signal Condition"),
      row("2", "Noise - Residential"),
      row("3", "SAFETY", { latitude: undefined, longitude: undefined }),
      row("4", "Non-Emergency Police Matter", { status: "Closed", incident_address: "100 WATER STREET" }),
    ]);
    expect(recs.map((r: any) => r.externalId)).toEqual(["nyc311:1", "nyc311:4"]);
    expect(recs[0]).toMatchObject({ category: "TRAFFIC_HAZARD", severity: "LOW", status: "ACTIVE" });
    expect(recs[0].createdAt.toISOString()).toBe("2026-10-28T06:05:57.000Z");
    expect(recs[1]).toMatchObject({ category: "CRIME", status: "RESOLVED", address: "100 WATER STREET" });
  });

  it("reads 311 timestamps as New York time, across daylight saving", () => {
    const at = (s: string) => parse311([row("t", "SAFETY", { created_date: s })])[0].createdAt.toISOString();
    expect(at("2026-07-01T12:00:00.000")).toBe("2026-07-01T16:00:00.000Z");
    expect(at("2026-12-01T12:00:00.000")).toBe("2026-12-01T17:00:00.000Z");
  });

  it("saves once, never duplicates, and indexes only on create", async () => {
    const sources = {
      nws: async () => [],
      nyc311: async () => parse311([row("9", "Damaged Tree")]),
    };
    await round(sources);
    await round(sources);
    const rows = await prisma.incident.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].createdAt.toISOString()).toBe("2026-10-28T06:05:57.000Z");
    expect(indexIncident).toHaveBeenCalledTimes(1);
  });

  it("saves a feed-only MTA alert, refreshes changed text, and does not send nearby push", async () => {
    const activeStart = Math.floor(Date.now() / 1000) - 60;
    const activeEnd = activeStart + 3600;
    const varint = (value: number) => {
      const bytes: number[] = [];
      let remaining = value;
      while (remaining > 127) {
        bytes.push((remaining & 0x7f) | 0x80);
        remaining = Math.floor(remaining / 128);
      }
      bytes.push(remaining);
      return bytes;
    };
    const text = (field: number, value: string) => {
      const bytes = Buffer.from(value);
      return [...varint(field * 8 + 2), ...varint(bytes.length), ...bytes];
    };
    const bytesField = (field: number, value: number[]) =>
      [...varint(field * 8 + 2), ...varint(value.length), ...value];
    const numberField = (field: number, value: number) => [...varint(field * 8), ...varint(value)];
    const translation = (value: string) => bytesField(1, text(1, value));
    const makeFeed = (title: string) => {
      const period = [...numberField(1, activeStart), ...numberField(2, activeEnd)];
      const alert = [
        ...bytesField(1, period),
        ...bytesField(10, translation(title)),
        ...bytesField(11, translation("Use another station.")),
      ];
      const entity = [...text(1, "mta-entity-1"), ...bytesField(5, alert)];
      const header = text(1, "2.0");
      return new Uint8Array([
        ...bytesField(1, header),
        ...bytesField(2, entity),
      ]);
    };
    const notify = vi.fn(async () => ({ matched: 0, sent: 0, failed: 0 }));
    const ingest = (title: string) => parseMtaRecords(makeFeed(title), new Map(), new Date());

    await runIngestRound(
      { nws: async () => [], nyc311: async () => [], mta: async () => ingest("A line delay") },
      notify
    );
    await runIngestRound(
      { nws: async () => [], nyc311: async () => [], mta: async () => ingest("A line service change") },
      notify
    );

    const [saved] = await prisma.incident.findMany();
    expect(await prisma.incident.count()).toBe(1);
    expect(saved).toMatchObject({
      externalId: "mta:mta-entity-1",
      source: "mta",
      title: "A line service change",
      latitude: null,
      longitude: null,
      status: "ACTIVE",
    });
    expect(indexIncident).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("updates status when 311 later reports the request closed", async () => {
    const open = parse311([row("5", "SAFETY")]);
    await round({ nws: async () => [], nyc311: async () => open });
    await round({ nws: async () => [], nyc311: async () => parse311([row("5", "SAFETY", { status: "Closed" })]) });
    const [r] = await prisma.incident.findMany();
    expect(r.status).toBe("RESOLVED");
    expect(r.resolvedAt).not.toBeNull();
  });

  it("ages out 311 after a failed fetch while still ingesting MTA without pushing it", async () => {
    await seed("nyc311:old", "nyc311", new Date(NOW.getTime() - 49 * HOUR_MS));
    const notify = vi.fn(async (_incidents: unknown[]) => ({ matched: 0, sent: 0, failed: 0 }));
    await runIngestRound({
      nws: async () => [{
        externalId: "nws:new", source: "nws", title: "Weather warning",
        category: "SEVERE_WEATHER", severity: "LOW", status: "ACTIVE",
        latitude: 40.7, longitude: -74, createdAt: NOW,
      }],
      nyc311: async () => { throw new Error("311 down"); },
      mta: async () => [{
        externalId: "mta:new", source: "mta", title: "Transit notice",
        category: "TRAFFIC_HAZARD", severity: "LOW", status: "ACTIVE",
        latitude: null, longitude: null, createdAt: NOW,
      }],
    }, notify, NOW);

    expect(await statusById()).toEqual({
      "nyc311:old": "RESOLVED", "nws:new": "ACTIVE", "mta:new": "ACTIVE",
    });
    expect(notify).toHaveBeenCalledOnce();
    expect(notify.mock.calls[0][0]).toMatchObject([{ externalId: "nws:new" }]);
  });

  it("resolves an NWS incident that is no longer reported, but not other sources", async () => {
    const recs = await fetchNwsRecords(nwsGet([alert("gone", "Severe")]));
    await round({ nws: async () => recs, nyc311: async () => parse311([row("7", "SAFETY")]) });
    await round({ nws: async () => [], nyc311: async () => parse311([row("7", "SAFETY")]) });
    const byId = Object.fromEntries((await prisma.incident.findMany()).map((i: any) => [i.externalId, i.status]));
    expect(byId["nws:gone"]).toBe("RESOLVED");
    expect(byId["nyc311:7"]).toBe("ACTIVE");
  });

  it("a failing source does not stop the other or leave NWS rows resolved", async () => {
    const recs = await fetchNwsRecords(nwsGet([alert("keep", "Severe")]));
    await round({ nws: async () => recs, nyc311: async () => [] });
    await round({
      nws: async () => {
        throw new Error("nws down");
      },
      nyc311: async () => parse311([row("8", "SAFETY")]),
    });
    const byId = Object.fromEntries((await prisma.incident.findMany()).map((i: any) => [i.externalId, i.status]));
    expect(byId["nws:keep"]).toBe("ACTIVE");
    expect(byId["nyc311:8"]).toBe("ACTIVE");
  });

  it("ages out open 311 incidents at 48 hours, and only those", async () => {
    const edge = new Date(NOW.getTime() - 48 * HOUR_MS);
    await seed("nyc311:old", "nyc311", new Date(edge.getTime() - 1000));
    await seed("nyc311:edge", "nyc311", edge);
    await seed("nyc311:investigating", "nyc311", new Date(edge.getTime() - 1000), { status: "INVESTIGATING" });
    await seed("nyc311:young", "nyc311", new Date(edge.getTime() + 1000));
    await round({ nws: async () => [], nyc311: async () => [] });
    expect(await statusById()).toEqual({
      "nyc311:old": "RESOLVED",
      "nyc311:edge": "RESOLVED",
      "nyc311:investigating": "RESOLVED",
      "nyc311:young": "ACTIVE",
    });
    const old = await prisma.incident.findUniqueOrThrow({ where: { externalId: "nyc311:old" } });
    expect(old.resolvedAt?.toISOString()).toBe(NOW.toISOString());
  });

  it("leaves other sources and already-resolved 311 rows alone when aging out", async () => {
    const longAgo = new Date(NOW.getTime() - 100 * HOUR_MS);
    const resolvedAt = new Date(NOW.getTime() - 90 * HOUR_MS);
    await seed("report:old", "USER_REPORT", longAgo);
    await seed("demo:old", "DEMO_CAD", longAgo);
    await seed("nyc311:closed", "nyc311", longAgo, { status: "RESOLVED", resolvedAt });
    await round({ nws: async () => [], nyc311: async () => [] });
    expect(await statusById()).toEqual({ "report:old": "ACTIVE", "demo:old": "ACTIVE", "nyc311:closed": "RESOLVED" });
    const closed = await prisma.incident.findUniqueOrThrow({ where: { externalId: "nyc311:closed" } });
    expect(closed.resolvedAt?.toISOString()).toBe(resolvedAt.toISOString());
  });

  it("ages out even when the 311 request fails that round", async () => {
    await seed("nyc311:stale", "nyc311", new Date(NOW.getTime() - 49 * HOUR_MS));
    await round({
      nws: async () => [],
      nyc311: async () => {
        throw new Error("311 down");
      },
    });
    expect(await statusById()).toEqual({ "nyc311:stale": "RESOLVED" });
  });

  it("never ages out a request the same round fetched", async () => {
    // Older than the window by its own timestamp, yet in 311's response:
    // the repeated New York hour can produce exactly this.
    const stale = parse311([row("dst", "SAFETY", { created_date: "2026-10-26T01:30:00.000" })]);
    await round({ nws: async () => [], nyc311: async () => stale });
    expect(await statusById()).toEqual({ "nyc311:dst": "ACTIVE" });
  });

  it("gives the 311 fetch the round's own time", async () => {
    const nyc311 = vi.fn(async () => []);
    await round({ nws: async () => [], nyc311 });
    expect(nyc311).toHaveBeenCalledWith(NOW);
  });

  it("asks 311 for exactly the window it ages out from", async () => {
    const { fetch311Records, windowStart311 } = await import("../../apps/worker/src/ingest/nyc311");
    expect(windowStart311(NOW).toISOString()).toBe(new Date(NOW.getTime() - 48 * HOUR_MS).toISOString());
    let where = "";
    await fetch311Records(async (_url: string, params?: Record<string, string | number>) => {
      where = String(params?.$where);
      return [];
    }, NOW);
    // 2026-10-26T12:00Z is 08:00 in New York (EDT); 311 compares local times.
    expect(where).toContain("created_date > '2026-10-26T08:00:00'");
  });

  it("still saves the incident when coordinate indexing fails", async () => {
    indexIncident.mockRejectedValueOnce(new Error("redis down"));
    await round({ nws: async () => [], nyc311: async () => parse311([row("6", "SAFETY")]) });
    expect(await prisma.incident.count()).toBe(1);
  });
});
