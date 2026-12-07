// Pure helpers for the incident map: severity styling, accessible pin names,
// and the initial view. No Leaflet import, so the server-rendered key and the
// unit tests can use it. Behavior: docs/specs/incidents/incident-map.md.
import type { IncidentListItem } from "@project/domain";
import type { SafetyFacility, SafetyFacilityKind } from "@project/services";

export type MapIncident = Pick<
  IncidentListItem,
  "id" | "title" | "severity" | "category" | "address" | "latitude" | "longitude"
>;

type Severity = IncidentListItem["severity"];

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

export const FACILITY_PIN: Record<
  SafetyFacilityKind,
  { label: string; letter: string; color: string }
> = {
  POLICE: { label: "Police station", letter: "P", color: "#1e3a8a" },
  FIRE_STATION: { label: "Fire station", letter: "F", color: "#7f1d1d" },
  EMERGENCY_DEPARTMENT: { label: "Emergency department", letter: "E", color: "#14532d" },
};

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
export function pinName(incident: Pick<MapIncident, "severity" | "title">): string {
  return `${SEVERITY_PIN[incident.severity].label} severity: ${incident.title}`;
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

export function incidentAnchorId(id: string): string {
  return `incident-${id}`;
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

export type InitialView =
  | { kind: "center"; center: [number, number]; zoom: number }
  | { kind: "bounds"; bounds: [[number, number], [number, number]] };

// A saved location wins: fitting every pin can span the whole state, and at
// that zoom the user's own pin is a speck. Otherwise fit every pin, and with
// nothing to show fall back to the city.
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
  if (incidents.length === 0) {
    return { kind: "center", center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM };
  }
  const lats = incidents.map((i) => i.latitude);
  const lngs = incidents.map((i) => i.longitude);
  return {
    kind: "bounds",
    bounds: [
      [Math.min(...lats), Math.min(...lngs)],
      [Math.max(...lats), Math.max(...lngs)],
    ],
  };
}
