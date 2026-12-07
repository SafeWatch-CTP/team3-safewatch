import sampleData from "./data/nyc-safety-facilities.json";

export type SafetyFacilityKind = "POLICE" | "FIRE_STATION" | "EMERGENCY_DEPARTMENT";
export type SafetyFacilitySource = "sample" | "overpass";

export type SafetyFacility = {
  id: string;
  kind: SafetyFacilityKind;
  name: string | null;
  address: string | null;
  latitude: number;
  longitude: number;
};

export type NearbySafetyFacilities = {
  source: SafetyFacilitySource;
  facilities: SafetyFacility[];
};

export type SafetyFacilitiesHealth =
  | { source: "sample"; status: "ok" | "error" }
  | { source: "overpass"; status: "configured" | "error" };

type Coordinates = { latitude: number; longitude: number };
type Tags = Record<string, string>;

// Fixed search area: south, west, north, east of New York City, covering all
// five boroughs. Server-defined, so the client never chooses the area.
const NYC_BOUNDS = { south: 40.47, west: -74.3, north: 40.95, east: -73.68 };
// The public Overpass server queues busy requests, so a slow first load is normal.
const REQUEST_TIMEOUT_MS = 90_000;
const OVERPASS_TIMEOUT_SECONDS = 60;
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 3_000;
const RETRYABLE_STATUSES = new Set([429, 502, 503, 504]);
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const KIND_ORDER: SafetyFacilityKind[] = ["POLICE", "FIRE_STATION", "EMERGENCY_DEPARTMENT"];
const OVERPASS_URL_ENV = "SAFETY_FACILITIES_OVERPASS_URL";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFacilityKind(value: unknown): value is SafetyFacilityKind {
  return value === "POLICE" || value === "FIRE_STATION" || value === "EMERGENCY_DEPARTMENT";
}

function coordinatesFrom(latitude: unknown, longitude: unknown): Coordinates | null {
  if (
    typeof latitude !== "number" ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    typeof longitude !== "number" ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }
  return { latitude, longitude };
}

function parseSampleData(value: unknown): SafetyFacility[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;

  const facilities: SafetyFacility[] = [];
  for (const record of value) {
    const coordinates = isRecord(record)
      ? coordinatesFrom(record.latitude, record.longitude)
      : null;
    if (
      !isRecord(record) ||
      typeof record.id !== "string" ||
      !isFacilityKind(record.kind) ||
      (typeof record.name !== "string" && record.name !== null) ||
      (typeof record.address !== "string" && record.address !== null) ||
      !coordinates
    ) {
      return null;
    }

    facilities.push({
      id: record.id,
      kind: record.kind,
      name: record.name,
      address: record.address,
      ...coordinates,
    });
  }
  return facilities;
}

const SAMPLE_FACILITIES = parseSampleData(sampleData);

function configuredOverpassUrl(): string | null {
  const configuredUrl = process.env[OVERPASS_URL_ENV];
  if (configuredUrl === undefined || configuredUrl === "") return null;

  const url = new URL(configuredUrl);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`${OVERPASS_URL_ENV} must use HTTP or HTTPS.`);
  }
  return url.toString();
}

function selectedProvider(): { source: "sample" } | { source: "overpass"; url: string } {
  const url = configuredOverpassUrl();
  if (url) return { source: "overpass", url };
  if (!SAMPLE_FACILITIES) {
    throw new Error("The local safety-facility sample data is invalid.");
  }
  return { source: "sample" };
}

export function getSafetyFacilitiesSource(): SafetyFacilitySource {
  return selectedProvider().source;
}

export function safetyFacilitiesHealth(): SafetyFacilitiesHealth {
  try {
    const provider = selectedProvider();
    return provider.source === "sample"
      ? { source: "sample", status: "ok" }
      : { source: "overpass", status: "configured" };
  } catch {
    const isConfigured =
      process.env[OVERPASS_URL_ENV] !== undefined && process.env[OVERPASS_URL_ENV] !== "";
    return isConfigured
      ? { source: "overpass", status: "error" }
      : { source: "sample", status: "error" };
  }
}

function inCityBounds({ latitude, longitude }: Coordinates): boolean {
  return (
    latitude >= NYC_BOUNDS.south &&
    latitude <= NYC_BOUNDS.north &&
    longitude >= NYC_BOUNDS.west &&
    longitude <= NYC_BOUNDS.east
  );
}

function sortFacilities(facilities: SafetyFacility[]): SafetyFacility[] {
  return facilities.sort(
    (left, right) =>
      KIND_ORDER.indexOf(left.kind) - KIND_ORDER.indexOf(right.kind) ||
      (left.name === null ? 1 : 0) - (right.name === null ? 1 : 0) ||
      (left.name ?? "").localeCompare(right.name ?? "") ||
      left.id.localeCompare(right.id)
  );
}

function facilityKind(tags: Tags): SafetyFacilityKind | null {
  if (tags.amenity === "police") return "POLICE";
  if (tags.amenity === "fire_station") return "FIRE_STATION";
  if (
    tags.healthcare === "emergency_ward" ||
    tags.emergency === "emergency_ward" ||
    (tags.amenity === "hospital" && tags.emergency === "yes")
  ) {
    return "EMERGENCY_DEPARTMENT";
  }
  return null;
}

function elementTags(value: unknown): Tags {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string")
  );
}

function elementCoordinates(element: Record<string, unknown>): Coordinates | null {
  const center = isRecord(element.center) ? element.center : null;
  return coordinatesFrom(element.lat ?? center?.lat, element.lon ?? center?.lon);
}

function addressFromTags(tags: Tags): string | null {
  if (tags["addr:full"]) return tags["addr:full"];
  const street = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ");
  const locality = [tags["addr:city"], tags["addr:postcode"]].filter(Boolean).join(" ");
  return [street, locality].filter(Boolean).join(", ") || null;
}

function overpassQuery(): string {
  const { south, west, north, east } = NYC_BOUNDS;
  const bbox = `(${south},${west},${north},${east})`;
  return [
    `[out:json][timeout:${OVERPASS_TIMEOUT_SECONDS}];`,
    "(",
    `nwr${bbox}["amenity"="police"];`,
    `nwr${bbox}["amenity"="fire_station"];`,
    `nwr${bbox}["amenity"="hospital"]["emergency"="yes"];`,
    `nwr${bbox}["healthcare"="emergency_ward"];`,
    `nwr${bbox}["emergency"="emergency_ward"];`,
    ");",
    "out center tags;",
  ].join("\n");
}

function parseOverpassElements(value: unknown): SafetyFacility[] {
  if (!isRecord(value) || !Array.isArray(value.elements)) {
    throw new Error("OpenStreetMap returned an invalid response.");
  }

  const unique = new Map<string, SafetyFacility>();
  for (const element of value.elements) {
    if (
      !isRecord(element) ||
      typeof element.type !== "string" ||
      typeof element.id !== "number" ||
      !Number.isSafeInteger(element.id)
    ) {
      continue;
    }

    const tags = elementTags(element.tags);
    const kind = facilityKind(tags);
    const coordinates = elementCoordinates(element);
    if (!kind || !coordinates) continue;

    if (!inCityBounds(coordinates)) continue;

    const id = `${element.type}/${element.id}`;
    unique.set(id, {
      id,
      kind,
      name: tags.name ?? null,
      address: addressFromTags(tags),
      ...coordinates,
    });
  }

  return sortFacilities([...unique.values()]);
}

let cache: { key: string; expiresAt: number; result: NearbySafetyFacilities } | null = null;

export function clearSafetyFacilitiesCache(): void {
  cache = null;
}

export async function findCitySafetyFacilities(): Promise<NearbySafetyFacilities> {
  const provider = selectedProvider();
  if (provider.source === "sample") {
    return {
      source: "sample",
      facilities: sortFacilities((SAMPLE_FACILITIES ?? []).filter(inCityBounds)),
    };
  }

  if (cache && cache.key === provider.url && cache.expiresAt > Date.now()) return cache.result;

  let response: Response | null = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    response = await fetch(provider.url, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        "User-Agent": "SafeWatch/0.1 (public safety facilities)",
      },
      body: new URLSearchParams({ data: overpassQuery() }),
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.ok || !RETRYABLE_STATUSES.has(response.status) || attempt === MAX_ATTEMPTS) break;
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS * attempt));
  }
  if (!response || !response.ok) {
    throw new Error(`OpenStreetMap request failed with status ${response?.status}.`);
  }

  const result: NearbySafetyFacilities = {
    source: "overpass",
    facilities: parseOverpassElements(await response.json()),
  };
  cache = { key: provider.url, expiresAt: Date.now() + CACHE_TTL_MS, result };
  return result;
}
