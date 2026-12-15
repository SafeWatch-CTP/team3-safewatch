// Pure helpers for the incident map: severity styling, accessible pin names,
// and the initial view. No Leaflet import, so the server-rendered key and the
// unit tests can use it. Behavior: docs/specs/incidents/incident-map.md.
import type { RecentIncident } from "@project/domain";
import type { SafetyFacility, SafetyFacilityKind } from "@project/services";

export type MapIncident = Omit<
  Pick<
    RecentIncident,
    | "id"
    | "title"
    | "status"
    | "severity"
    | "category"
    | "address"
    | "latitude"
    | "longitude"
    | "isCommunityReport"
    | "sourceLabel"
  >,
  "latitude" | "longitude"
> & {
  latitude: number;
  longitude: number;
  /** A Date from the page load; ISO text once a refresh has replaced it. */
  createdAt: RecentIncident["createdAt"] | string;
};

type Severity = RecentIncident["severity"];

// Feed order (most severe first). Each color keeps at least 4.5:1 contrast
// with the white letter on the pin; the letter means severity is never
// conveyed by color alone.
export const SEVERITY_PIN: Record<Severity, { label: string; letter: string; color: string }> = {
  CRITICAL: { label: "Critical", letter: "C", color: "#991b1b" },
  HIGH: { label: "High", letter: "H", color: "#c2410c" },
  MEDIUM: { label: "Medium", letter: "M", color: "#854d0e" },
  LOW: { label: "Low", letter: "L", color: "#1d4ed8" },
};

export const SEVERITY_ORDER = Object.keys(SEVERITY_PIN) as Severity[];

// Category glyphs as SVG nodes on a 24x24 grid, one entry per
// IncidentCategory in the database schema. The artwork is Lucide's
// (ISC licence, (c) Lucide Icons and Contributors): shield-exclamation-point,
// flame, heart-pulse, cloud-lightning, car, users and circle-question-mark.
//
// It is inlined as data rather than imported as a React component because a
// pin is handed to Leaflet's divIcon as a markup string, and turning a React
// element into a string in the browser means shipping react-dom/server to it.
// One table serves the pins, the map popups and the incident detail page, so
// the glyph for a category cannot differ between them.
export type GlyphNode =
  | ["path", { d: string }]
  | ["circle", { cx: string; cy: string; r: string }];

type Category = RecentIncident["category"];

export const CATEGORY_GLYPH: Record<Category, GlyphNode[]> = {
  CRIME: [
    [
      "path",
      {
        d: "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",
      },
    ],
    ["path", { d: "M12 8v4" }],
    ["path", { d: "M12 16h.01" }],
  ],
  FIRE: [
    [
      "path",
      {
        d: "M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4",
      },
    ],
  ],
  MEDICAL: [
    [
      "path",
      {
        d: "M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5",
      },
    ],
    ["path", { d: "M3.22 13H9.5l.5-1 2 4.5 2-7 1.5 3.5h5.27" }],
  ],
  SEVERE_WEATHER: [
    ["path", { d: "M6 16.326A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 .5 8.973" }],
    ["path", { d: "m13 12-3 5h4l-3 5" }],
  ],
  TRAFFIC_HAZARD: [
    [
      "path",
      {
        d: "M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2",
      },
    ],
    ["circle", { cx: "7", cy: "17", r: "2" }],
    ["path", { d: "M9 17h6" }],
    ["circle", { cx: "17", cy: "17", r: "2" }],
  ],
  CIVIL_UNREST: [
    ["path", { d: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" }],
    ["path", { d: "M16 3.128a4 4 0 0 1 0 7.744" }],
    ["path", { d: "M22 21v-2a4 4 0 0 0-3-3.87" }],
    ["circle", { cx: "9", cy: "7", r: "4" }],
  ],
  OTHER: [
    ["circle", { cx: "12", cy: "12", r: "10" }],
    ["path", { d: "M9 9.5a3 2.5 0 0 1 6 0c0 2-2 2-3 3.5" }],
    ["path", { d: "M12 17h.01" }],
  ],
  UNCATEGORIZED: [
    ["circle", { cx: "12", cy: "12", r: "10" }],
    ["path", { d: "M9 9.5a3 2.5 0 0 1 6 0c0 2-2 2-3 3.5" }],
    ["path", { d: "M12 17h.01" }],
  ],
};

// A category the schema has gained and this table has not falls back to the
// question mark, so a pin is never blank and never prints a raw enum value.
export function categoryGlyph(category: string): GlyphNode[] {
  return CATEGORY_GLYPH[category as Category] ?? CATEGORY_GLYPH.UNCATEGORIZED;
}

// The shared attributes of every glyph, whether it is built as a string for a
// pin or rendered as React in a popup, so the two cannot drift apart.
export const GLYPH_SVG_ATTRS = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2.25,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

// The glyph as markup, for Leaflet's divIcon. Every value interpolated here is
// from the table above, never from an incident, so there is nothing to escape.
export function categoryGlyphSvg(category: string, size = 16, color = "#fff"): string {
  return glyphSvg(categoryGlyph(category), size, color);
}

function glyphSvg(glyph: GlyphNode[], size: number, color: string): string {
  const nodes = glyph
    .map(([tag, attrs]) =>
      tag === "circle"
        ? `<circle cx="${attrs.cx}" cy="${attrs.cy}" r="${attrs.r}"/>`
        : `<path d="${attrs.d}"/>`
    )
    .join("");
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"` +
    ` viewBox="${GLYPH_SVG_ATTRS.viewBox}" fill="none" stroke="${color}"` +
    ` stroke-width="${GLYPH_SVG_ATTRS.strokeWidth}" stroke-linecap="round"` +
    ` stroke-linejoin="round" aria-hidden="true">${nodes}</svg>`
  );
}

export const FACILITY_PIN: Record<SafetyFacilityKind, { label: string; color: string }> = {
  POLICE: { label: "Police station", color: "#1e3a8a" },
  FIRE_STATION: { label: "Fire station", color: "#7f1d1d" },
  EMERGENCY_DEPARTMENT: { label: "Emergency department", color: "#14532d" },
};

// Facility symbols, from lucide (siren, fire-extinguisher, cross). Each is
// deliberately not the artwork of the incident category it sits nearest to:
// a police station is not a shield (crime), a fire station is not a flame
// (fire), a hospital is not a heart (medical), so a facility pin is never
// read as an incident. One table for the pins, the popup, the key and the
// switch: docs/specs/incidents/incident-map.md.
export const FACILITY_GLYPH: Record<SafetyFacilityKind, GlyphNode[]> = {
  POLICE: [
    ["path", { d: "M7 18v-6a5 5 0 1 1 10 0v6" }],
    ["path", { d: "M5 21a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-1a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2z" }],
    ["path", { d: "M21 12h1" }],
    ["path", { d: "M18.5 4.5 18 5" }],
    ["path", { d: "M2 12h1" }],
    ["path", { d: "M12 2v1" }],
    ["path", { d: "m4.929 4.929.707.707" }],
    ["path", { d: "M12 12v6" }],
  ],
  FIRE_STATION: [
    ["path", { d: "M15 6.5V3a1 1 0 0 0-1-1h-2a1 1 0 0 0-1 1v3.5" }],
    ["path", { d: "M9 18h8" }],
    ["path", { d: "M18 3h-3" }],
    ["path", { d: "M11 3a6 6 0 0 0-6 6v11" }],
    ["path", { d: "M5 13h4" }],
    ["path", { d: "M17 10a4 4 0 0 0-8 0v10a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2Z" }],
  ],
  EMERGENCY_DEPARTMENT: [
    [
      "path",
      {
        d: "M4 9a2 2 0 0 0-2 2v2a2 2 0 0 0 2 2h4a1 1 0 0 1 1 1v4a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2v-4a1 1 0 0 1 1-1h4a2 2 0 0 0 2-2v-2a2 2 0 0 0-2-2h-4a1 1 0 0 1-1-1V4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4a1 1 0 0 1-1 1z",
      },
    ],
  ],
};

export function facilityGlyphSvg(kind: SafetyFacilityKind, size = 16, color = "#fff"): string {
  return glyphSvg(FACILITY_GLYPH[kind], size, color);
}

// The facility types the user has switched off in the key. With none hidden
// the same array comes back, so nothing downstream re-renders for nothing.
export function filterFacilities<T extends { kind: SafetyFacilityKind }>(
  facilities: T[],
  hidden: ReadonlySet<SafetyFacilityKind>
): T[] {
  return hidden.size === 0 ? facilities : facilities.filter((facility) => !hidden.has(facility.kind));
}

export const FACILITY_ORDER = Object.keys(FACILITY_PIN) as SafetyFacilityKind[];

// The user's own point. A letterless dot, so it can't be mistaken for a
// severity or facility pin even before its colour is read.
export const USER_PIN = { label: "Your location", color: "#2563eb" };

export function userPinName(): string {
  return USER_PIN.label;
}

export function facilityPinName(facility: Pick<SafetyFacility, "kind" | "name">): string {
  const label = FACILITY_PIN[facility.kind].label;
  return facility.name ? `${label}: ${facility.name}` : label;
}

export function googleMapsDirectionsUrl(
  origin: Pick<SafetyFacility, "latitude" | "longitude"> | null,
  destination: Pick<SafetyFacility, "latitude" | "longitude">
): string {
  const url = new URL("https://www.google.com/maps/dir/");
  url.searchParams.set("api", "1");
  if (origin) url.searchParams.set("origin", `${origin.latitude},${origin.longitude}`);
  url.searchParams.set("destination", `${destination.latitude},${destination.longitude}`);
  return url.toString();
}

export function facilityBounds(
  facilities: Pick<SafetyFacility, "latitude" | "longitude">[]
): [[number, number], [number, number]] {
  const latitudes = facilities.map((point) => point.latitude);
  const longitudes = facilities.map((point) => point.longitude);
  return [
    [Math.min(...latitudes), Math.min(...longitudes)],
    [Math.max(...latitudes), Math.max(...longitudes)],
  ];
}

// The pin's accessible name. Leads with severity so a screen-reader user
// tabbing through pins hears the most important thing first.
export function pinName(incident: Pick<MapIncident, "severity" | "title" | "sourceLabel">): string {
  const source = incident.sourceLabel ? `${incident.sourceLabel}: ` : "";
  return `${SEVERITY_PIN[incident.severity].label} severity: ${source}${incident.title}`;
}

// "SEVERE_WEATHER" -> "Severe weather", so screen readers don't spell out
// the underscore.
export function categoryLabel(category: MapIncident["category"]): string {
  const words = category.toLowerCase().replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// Ingested titles often end in the very cross street the address repeats:
// "Assault in progress - Roosevelt Ave & Main St" beside "Roosevelt Ave &
// Main St, QUEENS". The address line is dropped when the title already
// carries it, rather than printing the place twice.
export function popupAddress(title: string, address: string | null): string | null {
  if (!address) return null;
  const words = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  // The borough or city is appended after a comma; the street part is what a
  // title repeats. Short fragments are ignored: they match by accident.
  const street = words(address.split(",")[0] ?? "");
  if (street.length >= 5 && words(title).includes(street)) return null;
  return address;
}

/**
 * Only what the map draws crosses to the client: the page load and the
 * refresh route both cut each incident to these fields. `description` stays
 * on the detail page.
 */
export function toMapIncident(incident: MapIncident): MapIncident {
  const {
    id,
    title,
    status,
    severity,
    category,
    address,
    latitude,
    longitude,
    createdAt,
    isCommunityReport,
    sourceLabel,
  } = incident;
  return {
    id,
    title,
    status,
    severity,
    category,
    address,
    latitude,
    longitude,
    createdAt,
    isCommunityReport,
    sourceLabel,
  };
}

// The page sends Date objects and the refresh route sends ISO text, so the
// same instant must compare equal across the two.
function sameInstant(a: MapIncident["createdAt"], b: MapIncident["createdAt"]): boolean {
  return new Date(a).getTime() === new Date(b).getTime();
}

function sameOnMap(a: MapIncident, b: MapIncident): boolean {
  return (
    a.id === b.id &&
    a.title === b.title &&
    a.status === b.status &&
    a.severity === b.severity &&
    a.category === b.category &&
    a.address === b.address &&
    a.latitude === b.latitude &&
    a.longitude === b.longitude &&
    Boolean(a.isCommunityReport) === Boolean(b.isCommunityReport) &&
    a.sourceLabel === b.sourceLabel &&
    sameInstant(a.createdAt, b.createdAt)
  );
}

/**
 * The refreshed list, in its own order, reusing the previous object for every
 * incident whose map fields are unchanged. Pin icons are cached per object,
 * so only pins that changed get a new element (and a focused pin keeps
 * focus). When nothing changed at all, `previous` itself comes back, so the
 * map doesn't re-render.
 */
export function mergeIncidents(previous: MapIncident[], next: MapIncident[]): MapIncident[] {
  const byId = new Map(previous.map((incident) => [incident.id, incident]));
  const merged = next.map((incident) => {
    const before = byId.get(incident.id);
    return before && sameOnMap(before, incident) ? before : incident;
  });
  const unchanged = merged.length === previous.length && merged.every((incident, index) => incident === previous[index]);
  return unchanged ? previous : merged;
}

/** A refresh response the map can draw; anything else counts as a failed read. */
export function isMapIncidentList(value: unknown): value is MapIncident[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        typeof item === "object" &&
        item !== null &&
        typeof item.id === "string" &&
        typeof item.title === "string" &&
        typeof item.status === "string" &&
        typeof item.severity === "string" &&
        typeof item.category === "string" &&
        Number.isFinite(item.latitude) &&
        Number.isFinite(item.longitude) &&
        (item.sourceLabel === null || item.sourceLabel === "MTA")
    )
  );
}

export function mapSummary(count: number): string {
  if (count === 0) return "No active incidents to show right now.";
  return count === 1
    ? "1 active incident is pinned on this map."
    : `${count} active incidents are pinned on this map.`;
}

export const DEFAULT_CENTER: [number, number] = [40.7128, -74.006]; // New York City
export const DEFAULT_ZOOM = 11;
export const MAX_FIT_ZOOM = 15;
// Neighbourhood scale: close enough that the saved pin is unmistakable, wide
// enough to keep nearby incidents in frame. A save goes closer (RECENTER_ZOOM)
// because it is a deliberate action, not an arrival.
export const SAVED_LOCATION_ZOOM = 13;

// The five boroughs: the same box as the facility search in
// packages/services/src/openstreetmap.ts. Keep the two in step.
export const NYC_BOUNDS = { south: 40.47, west: -74.3, north: 40.95, east: -73.68 };

export function inNewYorkCity(point: { latitude: number; longitude: number }): boolean {
  return (
    point.latitude >= NYC_BOUNDS.south &&
    point.latitude <= NYC_BOUNDS.north &&
    point.longitude >= NYC_BOUNDS.west &&
    point.longitude <= NYC_BOUNDS.east
  );
}

export type InitialView =
  | { kind: "center"; center: [number, number]; zoom: number }
  | { kind: "bounds"; bounds: [[number, number], [number, number]] };

// A saved location wins: at a fit's zoom the user's own pin is a speck.
// Otherwise fit the pins inside the city. Weather alerts cover the whole
// state, and fitting them too opens the map on all of New York State
// (incident-map.md, "The opening fit is the city, not every pin"). With no
// pin in the city, fall back to its center.
export function initialView(
  incidents: Pick<MapIncident, "latitude" | "longitude">[],
  savedLocation: { latitude: number; longitude: number } | null = null
): InitialView {
  if (savedLocation) {
    return {
      kind: "center",
      center: [savedLocation.latitude, savedLocation.longitude],
      zoom: SAVED_LOCATION_ZOOM,
    };
  }
  const inCity = incidents.filter(inNewYorkCity);
  if (inCity.length === 0) {
    return { kind: "center", center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM };
  }
  const lats = inCity.map((i) => i.latitude);
  const lngs = inCity.map((i) => i.longitude);
  return {
    kind: "bounds",
    bounds: [
      [Math.min(...lats), Math.min(...lngs)],
      [Math.max(...lats), Math.max(...lngs)],
    ],
  };
}
// docs/specs/incidents/incident-map.md, "Kept clear of the overlays".
// Screen boxes, as getBoundingClientRect gives them.
export type Box = { top: number; right: number; bottom: number; left: number };
export type Insets = Box;
export type Edge = keyof Insets;

// How far the overlays floating over the map (the location bar, the nav, the
// facility stack, the report button, the map controls) cover it, measured in
// from each edge. An overlay may name the edge it covers: a corner stack that
// is taller than it is wide still belongs to the bottom. Otherwise a band
// wider than it is tall covers the top or bottom edge nearest its middle; a
// taller one, the left or right.
export function overlayInsets(frame: Box, overlays: (Box & { edge?: Edge })[]): Insets {
  const insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  for (const overlay of overlays) {
    const top = Math.max(overlay.top, frame.top);
    const bottom = Math.min(overlay.bottom, frame.bottom);
    const left = Math.max(overlay.left, frame.left);
    const right = Math.min(overlay.right, frame.right);
    if (right <= left || bottom <= top) continue; // not over the map
    const named = {
      top: bottom - frame.top,
      bottom: frame.bottom - top,
      left: right - frame.left,
      right: frame.right - left,
    };
    if (overlay.edge) {
      insets[overlay.edge] = Math.max(insets[overlay.edge], named[overlay.edge]);
      continue;
    }
    if (right - left >= bottom - top) {
      if ((top + bottom) / 2 < (frame.top + frame.bottom) / 2) insets.top = Math.max(insets.top, bottom - frame.top);
      else insets.bottom = Math.max(insets.bottom, frame.bottom - top);
    } else if ((left + right) / 2 < (frame.left + frame.right) / 2) {
      insets.left = Math.max(insets.left, right - frame.left);
    } else {
      insets.right = Math.max(insets.right, frame.right - left);
    }
  }
  return insets;
}

// The map.panBy offset that brings `target` inside the map, clear of the
// insets by `margin`. When the target is taller or wider than the clear
// space, its top and left edges win: a popup's title and close button are
// at its top.
export function panToClear(target: Box, frame: Box, insets: Insets, margin = 8): { dx: number; dy: number } {
  const axis = (start: number, end: number, low: number, high: number) =>
    start < low ? start - low : end > high ? Math.min(end - high, start - low) : 0;
  return {
    dx: axis(target.left, target.right, frame.left + insets.left + margin, frame.right - insets.right - margin),
    dy: axis(target.top, target.bottom, frame.top + insets.top + margin, frame.bottom - insets.bottom - margin),
  };
}

// What the facility layer's live region says. One region, always on the
// page, carries every state: a status card that mounts with its text is
// often not read, and a key toggle that changes the pins said nothing.
export type FacilityPhase = "off" | "loading" | "error" | "ready";

export function facilityAnnouncement(phase: FacilityPhase, total: number, shown: number): string {
  switch (phase) {
    case "off":
      return "";
    case "loading":
      return "Loading emergency services…";
    case "error":
      return "Emergency services couldn’t be loaded. The incident map is still available.";
    case "ready":
      if (total === 0) return "No matching facilities were found in New York City.";
      if (shown === 0) return "Every facility type is switched off in the key.";
      return `${shown} emergency ${shown === 1 ? "service" : "services"} shown on the map.`;
  }
}
