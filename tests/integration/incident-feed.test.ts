import { beforeAll, describe, expect, it } from "vitest";

// Feed tab queries: docs/specs/incidents/incident-feed.md
describe("recent incidents for the Feed tab", () => {
  let prisma: any;
  let listRecentIncidents: any;
  let listIncidentFeedPage: any;
  let getIncidentDetail: any;
  let ids: Record<string, string>;

  const base = { latitude: 40.7, longitude: -74.0 };

  beforeAll(async () => {
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;

    const dbModule = await import("@project/db");
    const domainModule = await import("@project/domain");

    prisma = dbModule.prisma;
    listRecentIncidents = domainModule.listRecentIncidents;
    listIncidentFeedPage = domainModule.listIncidentFeedPage;
    getIncidentDetail = domainModule.getIncidentDetail;

    await prisma.incident.deleteMany();

    const make = (title: string, data: Record<string, unknown>) =>
      prisma.incident.create({ data: { title, ...base, ...data } });

    const rows = {
      criticalYesterday: await make("Critical yesterday", {
        severity: "CRITICAL",
        category: "FIRE",
        createdAt: new Date("2025-01-04T00:00:00Z"),
      }),
      lowNewest: await make("Low newest", {
        severity: "LOW",
        category: "MEDICAL",
        createdAt: new Date("2025-01-05T00:00:00Z"),
      }),
      fireInvestigating: await make("Fire investigating", {
        severity: "MEDIUM",
        category: "FIRE",
        status: "INVESTIGATING",
        createdAt: new Date("2025-01-03T00:00:00Z"),
      }),
      resolvedFire: await make("Resolved fire", {
        severity: "HIGH",
        category: "FIRE",
        status: "RESOLVED",
        createdAt: new Date("2025-01-06T00:00:00Z"),
      }),
      cancelled: await make("Cancelled", {
        severity: "HIGH",
        status: "CANCELLED",
        createdAt: new Date("2025-01-07T00:00:00Z"),
      }),
    };
    ids = Object.fromEntries(Object.entries(rows).map(([k, v]: any) => [k, v.id]));

    await prisma.incidentUpdate.createMany({
      data: [
        { incidentId: ids.criticalYesterday, message: "Second", createdAt: new Date("2025-01-04T02:00:00Z") },
        { incidentId: ids.criticalYesterday, message: "First", createdAt: new Date("2025-01-04T01:00:00Z") },
      ],
    });
  });

  it("lists active and investigating incidents newest first, ignoring severity", async () => {
    const incidents = await listRecentIncidents();

    expect(incidents.map((i: any) => i.title)).toEqual([
      "Low newest",
      "Critical yesterday",
      "Fire investigating",
    ]);
  });

  it("leaves out resolved and cancelled incidents", async () => {
    const titles = (await listRecentIncidents()).map((i: any) => i.title);

    expect(titles).not.toContain("Resolved fire");
    expect(titles).not.toContain("Cancelled");
  });

  it("narrows to one category", async () => {
    const incidents = await listRecentIncidents({ category: "FIRE" });

    expect(incidents.map((i: any) => i.title)).toEqual(["Critical yesterday", "Fire investigating"]);
  });

  it("returns an empty list when no incident has the category", async () => {
    expect(await listRecentIncidents({ category: "CRIME" })).toEqual([]);
  });

  it("returns only what a card shows", async () => {
    const [first] = await listRecentIncidents();

    // Grows only when a screen reading this query actually shows the field:
    // aiSummary is the card body with description as its fallback, updateCount
    // the "N reports" line, lastUpdateAt the "Updated" line, and status the home
    // map's popups (the feed card does not print it). Prisma's _count is
    // flattened away, so its shape never reaches the browser.
    expect(Object.keys(first).sort()).toEqual([
      "address",
      "aiSummary",
      "category",
      "createdAt",
      "description",
      "id",
      "isCommunityReport",
      "lastUpdateAt",
      "latitude",
      "longitude",
      "severity",
      "sourceLabel",
      "status",
      "title",
      "updateCount",
    ]);
    expect(first.latitude).toBe(base.latitude);
    expect(first.longitude).toBe(base.longitude);
    expect(first.sourceLabel).toBeNull();
  });

  it("dates the Updated line from the newest timeline update, not the row's last write", async () => {
    // A background write (an AI summary attempt) moves the row's updatedAt
    // but adds nothing to the timeline, so it must not read as an update.
    await prisma.incident.update({ where: { id: ids.lowNewest }, data: { aiSummaryAt: new Date() } });
    const touched = await prisma.incident.findUnique({ where: { id: ids.lowNewest } });
    expect(touched.updatedAt.getTime()).toBeGreaterThan(touched.createdAt.getTime() + 60_000);

    const byId = new Map<string, any>((await listRecentIncidents()).map((i: any) => [i.id, i]));

    expect(byId.get(ids.lowNewest).lastUpdateAt).toBeNull();
    // Inserted out of order: the newest is still the one reported.
    expect(byId.get(ids.criticalYesterday).lastUpdateAt).toEqual(new Date("2025-01-04T02:00:00Z"));
    expect(byId.get(ids.fireInvestigating).lastUpdateAt).toBeNull();
  });

  it("keeps MTA notices without coordinates in the feed and exposes only a safe source label", async () => {
    const row = await prisma.incident.create({
      data: {
        title: "Transit notice",
        source: "mta",
        severity: "LOW",
        category: "TRAFFIC_HAZARD",
        latitude: null,
        longitude: null,
      },
    });

    const [listed] = await listRecentIncidents({ category: "TRAFFIC_HAZARD" });
    const detail = await getIncidentDetail(row.id);

    expect(listed).toMatchObject({
      title: "Transit notice",
      latitude: null,
      longitude: null,
      sourceLabel: "MTA",
    });
    expect(detail).toMatchObject({ latitude: null, longitude: null, sourceLabel: "MTA" });
    expect(listed).not.toHaveProperty("source");
    expect(detail).not.toHaveProperty("source");

    await prisma.incident.delete({ where: { id: row.id } });
  });

  // docs/specs/incidents/community-report-label.md
  describe("community reports", () => {
    const sources = ["USER_REPORT", "nws", "nyc311", "DEMO_CAD", null];

    it("marks only USER_REPORT rows, in the feed and on the detail page", async () => {
      const made = [];
      for (const source of sources) {
        made.push(
          await prisma.incident.create({
            data: { title: `From ${source}`, severity: "LOW", category: "OTHER", source, ...base },
          }),
        );
      }

      const listed = await listRecentIncidents({ category: "OTHER" });
      const flag = (title: string) => listed.find((i: any) => i.title === title)?.isCommunityReport;
      expect(sources.map((s) => flag(`From ${s}`))).toEqual([true, false, false, false, false]);

      const details = await Promise.all(made.map((row: any) => getIncidentDetail(row.id)));
      expect(details.map((d: any) => d.isCommunityReport)).toEqual([true, false, false, false, false]);

      await prisma.incident.deleteMany({ where: { category: "OTHER" } });
    });

    it("never hands the raw source to a page", async () => {
      const row = await prisma.incident.create({
        data: { title: "Sourced", severity: "LOW", category: "OTHER", source: "nyc311", ...base },
      });

      const [listed] = await listRecentIncidents({ category: "OTHER" });
      expect(listed).not.toHaveProperty("source");
      expect(await getIncidentDetail(row.id)).not.toHaveProperty("source");

      await prisma.incident.deleteMany({ where: { category: "OTHER" } });
    });
  });

  it("returns at most 50 incidents", async () => {
    await prisma.incident.createMany({
      data: Array.from({ length: 55 }, (_, n) => ({
        title: `Bulk ${n}`,
        severity: "LOW",
        category: "OTHER",
        createdAt: new Date(Date.UTC(2025, 1, 1, 0, n)),
        ...base,
      })),
    });

    const incidents = await listRecentIncidents();

    expect(incidents).toHaveLength(50);
    expect(incidents[0].title).toBe("Bulk 54");

    await prisma.incident.deleteMany({ where: { category: "OTHER" } });
  });

  it("paginates matching active incidents without gaps when timestamps tie", async () => {
    await prisma.incident.createMany({
      data: Array.from({ length: 101 }, (_, n) => ({
        title: `Page ${n}`,
        severity: "LOW",
        category: "CIVIL_UNREST",
        createdAt: new Date("2025-02-01T00:00:00Z"),
        ...base,
      })),
    });

    try {
      const first = await listIncidentFeedPage({ category: "CIVIL_UNREST" });
      expect(first.incidents).toHaveLength(50);
      expect(first.next).not.toBeNull();
      await prisma.incident.delete({ where: { id: first.next.id } });
      const second = await listIncidentFeedPage({ category: "CIVIL_UNREST", before: first.next });
      const third = await listIncidentFeedPage({ category: "CIVIL_UNREST", before: second.next });
      expect(second.incidents).toHaveLength(50);
      expect(third.incidents).toHaveLength(1);
      expect(third.next).toBeNull();
      const ids = [...first.incidents, ...second.incidents, ...third.incidents].map((row: any) => row.id);
      expect(new Set(ids).size).toBe(101);
      expect(await listRecentIncidents({ category: "CIVIL_UNREST" })).toHaveLength(50);
    } finally {
      await prisma.incident.deleteMany({ where: { category: "CIVIL_UNREST" } });
    }
  });

  it("gives an incident's timeline oldest first, without alerts", async () => {
    const detail = await getIncidentDetail(ids.criticalYesterday);

    expect(detail.title).toBe("Critical yesterday");
    expect(detail.updates.map((u: any) => u.message)).toEqual(["First", "Second"]);
    expect(detail).not.toHaveProperty("alerts");
  });

  it("opens a resolved incident by id", async () => {
    const detail = await getIncidentDetail(ids.resolvedFire);

    expect(detail.status).toBe("RESOLVED");
  });

  it("returns null for a well-formed id that matches nothing", async () => {
    expect(await getIncidentDetail("cjld2cjxh0000qzrmn831i7rn")).toBeNull();
  });
});
