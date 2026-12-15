import { describe, expect, it } from "vitest";
import { IncidentCategory } from "@project/db";
import {
  CATEGORY_GLYPH,
  categoryGlyph,
  categoryGlyphSvg,
  DEFAULT_CENTER,
  DEFAULT_ZOOM,
  FACILITY_GLYPH,
  FACILITY_ORDER,
  FACILITY_PIN,
  facilityGlyphSvg,
  facilityAnnouncement,
  filterFacilities,
  overlayInsets,
  panToClear,
  SEVERITY_ORDER,
  SEVERITY_PIN,
  categoryLabel,
  facilityBounds,
  facilityPinName,
  googleMapsDirectionsUrl,
  initialView,
  isMapIncidentList,
  mapSummary,
  mergeIncidents,
  toMapIncident,
  pinName,
  popupAddress,
  SAVED_LOCATION_ZOOM,
  USER_PIN,
  userPinName,
  type MapIncident,
} from "../../apps/web/app/_components/incident-map-model";

// WCAG 2.x relative luminance and contrast ratio.
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("severity pins", () => {
  it("cover every severity, most severe first", () => {
    expect(SEVERITY_ORDER).toEqual(["CRITICAL", "HIGH", "MEDIUM", "LOW"]);
  });

  it("never rely on color alone: letters and colors are all distinct", () => {
    const pins = Object.values(SEVERITY_PIN);
    expect(new Set(pins.map((p) => p.letter)).size).toBe(pins.length);
    expect(new Set(pins.map((p) => p.color)).size).toBe(pins.length);
  });

  it.each(SEVERITY_ORDER)("%s keeps at least 4.5:1 contrast with its white letter", (severity) => {
    expect(contrast(SEVERITY_PIN[severity].color, "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });
});

describe("facility pins", () => {
  it("have distinct labels and accessible names", () => {
    expect(FACILITY_ORDER).toEqual(["POLICE", "FIRE_STATION", "EMERGENCY_DEPARTMENT"]);
    expect(new Set(Object.values(FACILITY_PIN).map((pin) => pin.color)).size).toBe(3);
    expect(facilityPinName({ kind: "POLICE", name: "Central Precinct" })).toBe(
      "Police station: Central Precinct"
    );
    expect(facilityPinName({ kind: "FIRE_STATION", name: null })).toBe("Fire station");
  });

  it("never rely on color alone: each type has its own symbol, unlike any incident glyph", () => {
    const facility = FACILITY_ORDER.map((kind) => JSON.stringify(FACILITY_GLYPH[kind]));
    expect(new Set(facility).size).toBe(FACILITY_ORDER.length);
    const incident = Object.values(CATEGORY_GLYPH).map((glyph) => JSON.stringify(glyph));
    for (const glyph of facility) expect(incident).not.toContain(glyph);
    for (const kind of FACILITY_ORDER) {
      expect(facilityGlyphSvg(kind)).toMatch(/^<svg [^>]*aria-hidden="true">(<path d="[^"]+"\/>)+<\/svg>$/);
    }
  });

  it("filters out the types switched off in the key, and only those", () => {
    const facilities = [
      { id: "1", kind: "POLICE" as const },
      { id: "2", kind: "FIRE_STATION" as const },
      { id: "3", kind: "EMERGENCY_DEPARTMENT" as const },
      { id: "4", kind: "POLICE" as const },
    ];
    expect(filterFacilities(facilities, new Set())).toBe(facilities);
    expect(filterFacilities(facilities, new Set(["POLICE"])).map((f) => f.id)).toEqual(["2", "3"]);
    expect(
      filterFacilities(facilities, new Set(["FIRE_STATION", "EMERGENCY_DEPARTMENT"])).map((f) => f.id)
    ).toEqual(["1", "4"]);
    expect(filterFacilities(facilities, new Set(FACILITY_ORDER))).toEqual([]);
  });

  it("keeps each white pin symbol at accessible contrast", () => {
    for (const pin of Object.values(FACILITY_PIN)) {
      expect(contrast(pin.color, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("fits the facility coordinates", () => {
    expect(
      facilityBounds([
        { latitude: 40.71, longitude: -74.01 },
        { latitude: 40.69, longitude: -73.99 },
      ])
    ).toEqual([
      [40.69, -74.01],
      [40.71, -73.99],
    ]);
  });

  it("builds a Google Maps route URL, omitting the origin when none is saved", () => {
    const destination = { latitude: 40.71, longitude: -73.99 };
    const withOrigin = new URL(
      googleMapsDirectionsUrl({ latitude: 40.7, longitude: -74 }, destination)
    );
    const withoutOrigin = new URL(googleMapsDirectionsUrl(null, destination));

    expect(withOrigin.origin).toBe("https://www.google.com");
    expect(withOrigin.searchParams.get("origin")).toBe("40.7,-74");
    expect(withOrigin.searchParams.get("destination")).toBe("40.71,-73.99");
    expect(withoutOrigin.searchParams.has("origin")).toBe(false);
    expect(withoutOrigin.searchParams.get("destination")).toBe("40.71,-73.99");
  });
});

describe("pinName", () => {
  it("leads with severity so it is heard first", () => {
    expect(pinName({ severity: "CRITICAL", title: "Building fire", sourceLabel: null })).toBe(
      "Critical severity: Building fire"
    );
    expect(pinName({ severity: "LOW", title: "Service change", sourceLabel: "MTA" })).toBe(
      "Low severity: MTA: Service change"
    );
  });
});

describe("category glyphs", () => {
  it("cover every category in the schema, so no pin falls back by accident", () => {
    expect(Object.keys(CATEGORY_GLYPH).sort()).toEqual(Object.values(IncidentCategory).sort());
  });

  it("gives every category at least one drawable node", () => {
    for (const [category, nodes] of Object.entries(CATEGORY_GLYPH)) {
      expect(nodes.length, category).toBeGreaterThan(0);
      for (const [tag, attrs] of nodes) {
        expect(["path", "circle"]).toContain(tag);
        if (tag === "path") expect(attrs).toHaveProperty("d");
        else expect(attrs).toMatchObject({ cx: expect.any(String), r: expect.any(String) });
      }
    }
  });

  it("tells the categories apart: no two share the same artwork", () => {
    // OTHER and UNCATEGORIZED are the one deliberate pair, both the question
    // mark, because neither says anything about what happened.
    const drawn = Object.entries(CATEGORY_GLYPH).map(
      ([category, nodes]) => [category, JSON.stringify(nodes)] as const
    );
    const byArtwork = new Map<string, string[]>();
    for (const [category, art] of drawn) {
      byArtwork.set(art, [...(byArtwork.get(art) ?? []), category]);
    }
    const shared = [...byArtwork.values()].filter((group) => group.length > 1);
    expect(shared).toEqual([["OTHER", "UNCATEGORIZED"]]);
  });

  it("falls back to the question mark for a category it has never heard of", () => {
    expect(categoryGlyph("TIME_TRAVEL")).toEqual(CATEGORY_GLYPH.UNCATEGORIZED);
  });

  it("builds pin markup that carries the category's own nodes", () => {
    const svg = categoryGlyphSvg("FIRE");
    const [tag, attrs] = CATEGORY_GLYPH.FIRE[0];
    if (tag !== "path") throw new Error("the fire glyph should be drawn as a path");
    expect(svg).toContain(attrs.d);
    expect(svg).toContain('aria-hidden="true"');
    expect(svg).toContain('viewBox="0 0 24 24"');
    // The pin draws it on the severity fill, so the stroke has to be white.
    expect(svg).toContain('stroke="#fff"');
  });

  it("builds markup for a multi-node glyph, circles included", () => {
    const svg = categoryGlyphSvg("TRAFFIC_HAZARD");
    expect(svg.match(/<path /g)).toHaveLength(2);
    expect(svg.match(/<circle /g)).toHaveLength(2);
  });

  it("closes every tag it opens, so Leaflet is handed valid markup", () => {
    for (const category of Object.keys(CATEGORY_GLYPH)) {
      const svg = categoryGlyphSvg(category);
      expect(svg.startsWith("<svg ")).toBe(true);
      expect(svg.endsWith("</svg>")).toBe(true);
      expect(svg).not.toContain("undefined");
    }
  });
});

describe("categoryLabel", () => {
  it.each([
    ["SEVERE_WEATHER", "Severe weather"],
    ["TRAFFIC_HAZARD", "Traffic hazard"],
    ["FIRE", "Fire"],
  ] as const)("%s reads as %s", (category, label) => {
    expect(categoryLabel(category)).toBe(label);
  });
});

describe("mapSummary", () => {
  it.each([
    [0, "No active incidents to show right now."],
    [1, "1 active incident is pinned on this map."],
    [3, "3 active incidents are pinned on this map."],
  ])("%i incidents", (count, text) => {
    expect(mapSummary(count)).toBe(text);
  });
});

describe("initialView", () => {
  it("falls back to the city when there is nothing to show", () => {
    expect(initialView([])).toEqual({ kind: "center", center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM });
  });

  it("fits a box around every pin in the city", () => {
    const view = initialView([
      { latitude: 40.7, longitude: -74.0 },
      { latitude: 40.8, longitude: -73.9 },
      { latitude: 40.6, longitude: -74.1 },
    ]);
    expect(view).toEqual({
      kind: "bounds",
      bounds: [
        [40.6, -74.1],
        [40.8, -73.9],
      ],
    });
  });

  it("leaves pins outside the city out of the fit, so a statewide alert can't zoom out to the state", () => {
    const view = initialView([
      { latitude: 40.7, longitude: -74.0 },
      { latitude: 42.89, longitude: -78.88 }, // Buffalo
      { latitude: 40.8, longitude: -73.9 },
      { latitude: 44.7, longitude: -73.45 }, // Plattsburgh
    ]);
    expect(view).toEqual({
      kind: "bounds",
      bounds: [
        [40.7, -74.0],
        [40.8, -73.9],
      ],
    });
  });

  it("falls back to the city when every pin is outside it", () => {
    expect(
      initialView([
        { latitude: 42.89, longitude: -78.88 },
        { latitude: 42.65, longitude: -73.75 },
      ])
    ).toEqual({ kind: "center", center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM });
  });

  it("counts a pin on each borough's far edge as in the city", () => {
    for (const point of [
      { latitude: 40.5, longitude: -74.25 }, // Tottenville, Staten Island
      { latitude: 40.91, longitude: -73.87 }, // Riverdale edge, Bronx
      { latitude: 40.74, longitude: -73.7 }, // Glen Oaks, Queens
      { latitude: 40.58, longitude: -73.96 }, // Coney Island, Brooklyn
    ]) {
      expect(initialView([point]).kind).toBe("bounds");
    }
  });

  it("opens on the saved location instead, so the user's own pin is never a speck", () => {
    expect(
      initialView(
        [
          { latitude: 40.7, longitude: -74.0 },
          { latitude: 44.5, longitude: -79.1 },
        ],
        { latitude: 40.82, longitude: -73.95 }
      )
    ).toEqual({ kind: "center", center: [40.82, -73.95], zoom: SAVED_LOCATION_ZOOM });
  });

  it("opens on the saved location even with no incidents to fit", () => {
    expect(initialView([], { latitude: 40.82, longitude: -73.95 })).toEqual({
      kind: "center",
      center: [40.82, -73.95],
      zoom: SAVED_LOCATION_ZOOM,
    });
  });

  it("uses a zero-size box for a single pin (the zoom cap stops it zooming to the max)", () => {
    expect(initialView([{ latitude: 40.7, longitude: -74.0 }])).toEqual({
      kind: "bounds",
      bounds: [
        [40.7, -74.0],
        [40.7, -74.0],
      ],
    });
  });
});

// docs/specs/location/location-on-map.md
describe("the user's own pin", () => {
  it("is named for what it marks", () => {
    expect(userPinName()).toBe("Your location");
  });

  it("carries no letter, so it is not read as a severity or facility pin", () => {
    expect(USER_PIN).not.toHaveProperty("letter");
  });

  it("uses a colour no other pin uses", () => {
    const others = [
      ...SEVERITY_ORDER.map((severity) => SEVERITY_PIN[severity].color),
      ...FACILITY_ORDER.map((kind) => FACILITY_PIN[kind].color),
    ];
    expect(others).not.toContain(USER_PIN.color);
  });
});

// docs/specs/incidents/incident-map.md — the popup prints a place once.
describe("popupAddress", () => {
  it("drops an address the title already carries, borough and all", () => {
    expect(
      popupAddress("Assault in progress - Roosevelt Ave & Main St", "Roosevelt Ave & Main St, QUEENS")
    ).toBeNull();
  });

  it("ignores punctuation and case when comparing", () => {
    expect(popupAddress("Damaged Tree — 480 EAST 141 STREET", "480 East 141 Street, BRONX")).toBeNull();
  });

  it("keeps an address the title does not mention", () => {
    expect(popupAddress("Damaged Tree — Branch Has Fallen", "480 EAST 141 STREET")).toBe(
      "480 EAST 141 STREET"
    );
  });

  it("keeps an address that only shares a short fragment", () => {
    expect(popupAddress("Fire at Pier 11", "11th Ave, QUEENS")).toBe("11th Ave, QUEENS");
  });

  it("has nothing to show when there is no address", () => {
    expect(popupAddress("Damaged Tree", null)).toBeNull();
  });
});

// docs/specs/incidents/incident-map.md, "Refresh"
describe("refreshing the pins", () => {
  const incident = (id: string, extra: Partial<MapIncident> = {}): MapIncident => ({
    id,
    title: `Incident ${id}`,
    status: "ACTIVE",
    severity: "HIGH",
    category: "FIRE",
    address: "1 Main St",
    latitude: 40.7,
    longitude: -74,
    createdAt: new Date("2026-12-09T12:00:00Z"),
    isCommunityReport: false,
    sourceLabel: null,
    ...extra,
  });

  it("adds a new incident, drops a gone one, and keeps the new order", () => {
    const a = incident("a");
    const b = incident("b");
    const merged = mergeIncidents([a, b], [incident("c"), incident("a")]);

    expect(merged.map((item) => item.id)).toEqual(["c", "a"]);
  });

  it("keeps the identical object for an unchanged incident, even when its date arrives as text", () => {
    const a = incident("a");
    const merged = mergeIncidents([a], [incident("c"), incident("a", { createdAt: "2026-12-09T12:00:00.000Z" })]);

    expect(merged[1]).toBe(a);
  });

  it("replaces an incident whose map fields changed", () => {
    const a = incident("a");
    for (const change of [
      { status: "INVESTIGATING" },
      { title: "Renamed" },
      { severity: "LOW" },
      { category: "CRIME" },
      { address: null },
      { latitude: 40.71 },
      { longitude: -74.01 },
      { isCommunityReport: true },
      { createdAt: new Date("2026-12-09T12:00:01Z") },
    ] as Partial<MapIncident>[]) {
      const next = incident("a", change);
      expect(mergeIncidents([a], [next])[0]).toBe(next);
    }
  });

  it("returns the previous list itself when nothing changed, so the map doesn't re-render", () => {
    const previous = [incident("a"), incident("b")];

    expect(mergeIncidents(previous, [incident("a"), incident("b")])).toBe(previous);
  });

  it("returns a new list when only the order changed", () => {
    const previous = [incident("a"), incident("b")];
    const merged = mergeIncidents(previous, [incident("b"), incident("a")]);

    expect(merged).not.toBe(previous);
    expect(merged[0]).toBe(previous[1]);
  });

  it("cuts an incident to the map's fields, leaving the description behind", () => {
    const full = { ...incident("a"), description: "Not for the map", reporterId: "someone" };

    expect(Object.keys(toMapIncident(full)).sort()).toEqual(
      ["address", "category", "createdAt", "id", "isCommunityReport", "latitude", "longitude", "severity", "sourceLabel", "status", "title"]
    );
  });

  it("accepts a well-formed refresh list and rejects anything else", () => {
    expect(isMapIncidentList([{ ...incident("a"), createdAt: "2026-12-09T12:00:00Z" }])).toBe(true);
    expect(isMapIncidentList([])).toBe(true);
    expect(isMapIncidentList(null)).toBe(false);
    expect(isMapIncidentList({ incidents: [] })).toBe(false);
    expect(isMapIncidentList([{ ...incident("a"), latitude: "40.7" }])).toBe(false);
    expect(isMapIncidentList([{ ...incident("a"), sourceLabel: "nyc311" }])).toBe(false);
    expect(isMapIncidentList([{ ...incident("a"), id: 7 }])).toBe(false);
  });
});

// docs/specs/incidents/incident-map.md, "Kept clear of the overlays"
describe("keeping a focused pin or an open popup clear of the overlays", () => {
  // A 390x844 phone map, a location bar across the top and the nav dock
  // across the bottom.
  const frame = { top: 0, left: 0, right: 390, bottom: 844 };
  const bar = { top: 12, left: 12, right: 378, bottom: 66 };
  const dock = { top: 755, left: 12, right: 378, bottom: 832 };

  it("measures the bar from the top edge and the dock from the bottom", () => {
    expect(overlayInsets(frame, [bar, dock])).toEqual({ top: 66, right: 0, bottom: 89, left: 0 });
  });

  it("counts a full-height rail as covering the left edge, not the top", () => {
    const rail = { top: 0, left: -40, right: 40, bottom: 844 };
    expect(overlayInsets(frame, [rail])).toEqual({ top: 0, right: 0, bottom: 0, left: 40 });
  });

  it("takes the edge an overlay names over the one its shape suggests", () => {
    // The facility stack: bottom-left, 250 wide and 300 tall, above the dock.
    const stack = { top: 432, left: 12, right: 262, bottom: 732 };
    expect(overlayInsets(frame, [{ ...stack, edge: "bottom" }])).toEqual({ top: 0, right: 0, bottom: 412, left: 0 });
    // Unnamed, its shape alone would wall off the left two thirds of the map.
    expect(overlayInsets(frame, [stack]).left).toBe(262);
  });

  it("ignores an overlay that isn't over the map", () => {
    expect(overlayInsets(frame, [{ top: 900, left: 0, right: 390, bottom: 980 }])).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
  });

  it("pans a pin hidden under the dock up until it clears it", () => {
    const pin = { top: 780, left: 100, right: 128, bottom: 808 };
    // The clear space ends at 844 - 89 - 8 = 747, so the pin's bottom moves up by 61.
    expect(panToClear(pin, frame, overlayInsets(frame, [bar, dock]))).toEqual({ dx: 0, dy: 61 });
  });

  it("pans a popup under the bar down until its top clears it", () => {
    const popup = { top: 20, left: 80, right: 340, bottom: 220 };
    expect(panToClear(popup, frame, overlayInsets(frame, [bar, dock]))).toEqual({ dx: 0, dy: -54 });
  });

  it("leaves a pin that is already clear where it is", () => {
    const pin = { top: 400, left: 100, right: 128, bottom: 428 };
    expect(panToClear(pin, frame, overlayInsets(frame, [bar, dock]))).toEqual({ dx: 0, dy: 0 });
  });

  it("keeps the top of a popup taller than the clear space in view", () => {
    const tall = { top: 100, left: 80, right: 340, bottom: 900 };
    // Moving its bottom into view would push its top under the bar; the top wins.
    expect(panToClear(tall, frame, overlayInsets(frame, [bar, dock]))).toEqual({ dx: 0, dy: 26 });
  });
});

describe("facilityAnnouncement", () => {
  it("says nothing while the layer is off", () => {
    expect(facilityAnnouncement("off", 0, 0)).toBe("");
  });

  it("names loading, failure and an empty city", () => {
    expect(facilityAnnouncement("loading", 0, 0)).toBe("Loading emergency services…");
    expect(facilityAnnouncement("error", 0, 0)).toMatch(/couldn’t be loaded/);
    expect(facilityAnnouncement("ready", 0, 0)).toBe(
      "No matching facilities were found in New York City.",
    );
  });

  it("counts the pins left after the key's filter", () => {
    expect(facilityAnnouncement("ready", 12, 5)).toBe("5 emergency services shown on the map.");
    expect(facilityAnnouncement("ready", 12, 1)).toBe("1 emergency service shown on the map.");
    expect(facilityAnnouncement("ready", 12, 0)).toBe(
      "Every facility type is switched off in the key.",
    );
  });
});
