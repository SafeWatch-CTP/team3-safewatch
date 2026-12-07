import { describe, expect, it } from "vitest";
import {
  DEFAULT_CENTER,
  DEFAULT_ZOOM,
  FACILITY_ORDER,
  FACILITY_PIN,
  SEVERITY_ORDER,
  SEVERITY_PIN,
  categoryLabel,
  facilityBounds,
  facilityPinName,
  googleMapsDirectionsUrl,
  initialView,
  mapSummary,
  pinName,
  popupAddress,
  SAVED_LOCATION_ZOOM,
  USER_PIN,
  userPinName,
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

  it("keeps each white pin letter at accessible contrast", () => {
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
    expect(pinName({ severity: "CRITICAL", title: "Building fire" })).toBe(
      "Critical severity: Building fire"
    );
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

  it("fits a box around every pin", () => {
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
