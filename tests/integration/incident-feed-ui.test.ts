import { describe, expect, it, vi } from "vitest";
import { IncidentCategory, IncidentSeverity, IncidentStatus } from "@project/db";
import type { RecentIncident } from "@project/domain";
import { CATEGORY_LABELS } from "../../apps/web/app/incident_feed/labels";
import { formatRelativeTime } from "../../apps/web/app/incident_feed/relative-time";
import { collectFeedPages, type FeedPage } from "../../apps/web/app/incident_feed/feed-pagination";
import { categoryHref, feedHref, feedQuery } from "../../apps/web/app/incident_feed/categories/mapping";

describe("Feed search navigation", () => {
  it("preserves and encodes the search when changing category or returning from details", () => {
    expect(categoryHref("fire", "W 42nd & 7th")).toBe("/incident_feed?category=FIRE&q=W+42nd+%26+7th");
    expect(categoryHref("all", "flood")).toBe("/incident_feed?q=flood");
    expect(feedHref("FIRE")).toBe("/incident_feed?category=FIRE");
    expect(feedQuery("FIRE", "flood")).toBe("?category=FIRE&q=flood");
  });
});

describe("Feed pagination refresh", () => {
  it("rebuilds the previously loaded depth, stopping at the last page", async () => {
    const cursor = { id: "cjld2cjxh0000qzrmn831i7rn", createdAt: "2025-02-01T00:00:00.000Z" };
    const incident: RecentIncident = {
      id: "first", title: "First", status: IncidentStatus.ACTIVE, description: null,
      severity: IncidentSeverity.LOW, category: IncidentCategory.FIRE, address: null,
      latitude: null, longitude: null, createdAt: new Date(cursor.createdAt),
      updatedAt: new Date(cursor.createdAt), aiSummary: null, updateCount: 0,
      isCommunityReport: false, sourceLabel: null,
    };
    const older = { ...incident, id: "older" };
    const first: FeedPage = { incidents: [incident], next: cursor };
    const load = vi.fn(async () => ({ incidents: [older], next: null }));
    expect(await collectFeedPages(first, 3, load)).toEqual({ incidents: [incident, older], next: null });
    expect(load).toHaveBeenCalledOnce();
    expect(load).toHaveBeenCalledWith(cursor);
  });

  it("surfaces a failed page read instead of returning a partial refresh", async () => {
    const first: FeedPage = {
      incidents: [],
      next: { id: "cjld2cjxh0000qzrmn831i7rn", createdAt: "2025-02-01T00:00:00.000Z" },
    };
    await expect(collectFeedPages(first, 2, async () => { throw new Error("offline"); })).rejects.toThrow("offline");
  });
});

describe("Feed tab relative time", () => {
  const now = new Date("2025-03-10T12:00:00Z");
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const MIN = 60_000;

  it("reads under a minute as just now", () => {
    expect(formatRelativeTime(ago(0), now)).toBe("Just now");
    expect(formatRelativeTime(ago(59_000), now)).toBe("Just now");
  });

  it("counts minutes, hours and days", () => {
    expect(formatRelativeTime(ago(5 * MIN), now)).toBe("5 mins ago");
    expect(formatRelativeTime(ago(2 * 60 * MIN), now)).toBe("2 hrs ago");
    expect(formatRelativeTime(ago(3 * 24 * 60 * MIN), now)).toBe("3 days ago");
  });

  it("uses the singular for one", () => {
    expect(formatRelativeTime(ago(MIN), now)).toBe("1 min ago");
    expect(formatRelativeTime(ago(60 * MIN), now)).toBe("1 hr ago");
    expect(formatRelativeTime(ago(24 * 60 * MIN), now)).toBe("1 day ago");
  });

  it("switches unit at the boundary", () => {
    expect(formatRelativeTime(ago(59 * MIN), now)).toBe("59 mins ago");
    expect(formatRelativeTime(ago(23 * 60 * MIN + 59 * MIN), now)).toBe("23 hrs ago");
  });

  it("treats a time in the future as just now", () => {
    expect(formatRelativeTime(ago(-10 * MIN), now)).toBe("Just now");
  });
});

describe("Feed tab category labels", () => {
  it("has a label for every category in the schema, and no others", () => {
    expect(Object.keys(CATEGORY_LABELS).sort()).toEqual(Object.values(IncidentCategory).sort());
  });
});
