// Address lookup seam (ADR-0016): a bundled NYC fixture by default, a
// Nominatim-compatible /search endpoint when GEOCODER_NOMINATIM_URL is set.
// Behavior: docs/specs/location/user-location.md.
import sampleData from "./data/nyc-geocode-sample.json";

export type GeocodeSource = "sample" | "nominatim";

export type GeocodeMatch = {
  source: GeocodeSource;
  label: string;
  latitude: number;
  longitude: number;
};

export type GeocoderHealth =
  | { source: "sample"; status: "ok" | "error" }
  | { source: "nominatim"; status: "configured" | "error" };

type SampleEntry = { label: string; latitude: number; longitude: number };

const NOMINATIM_URL_ENV = "GEOCODER_NOMINATIM_URL";
// Nominatim's usage policy asks for an identifying User-Agent.
const USER_AGENT = "SafeWatch/0.1 (address lookup)";
// Spacing wait plus request time stays under the browser's 10 s timeout, so
// the user gets the route's error rather than a client-side timeout.
const MIN_REQUEST_SPACING_MS = 1_000;
const MAX_QUEUE_WAIT_MS = 3_000;
const REQUEST_TIMEOUT_MS = 6_000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;

const WORD_FORMS: Record<string, string> = {
  avenue: "ave",
  av: "ave",
  street: "st",
  east: "e",
  west: "w",
  fifth: "5th",
};
const TRAILING_LOCALITY_WORDS = new Set(["new", "york", "ny", "nyc", "manhattan", "brooklyn", "usa", "us"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isLatitude(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= -90 && value <= 90;
}

function isLongitude(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= -180 && value <= 180;
}

// Fixture matching only: "350 Fifth Avenue, New York, NY 10118" and
// "350 5th ave" both become "350 5th ave".
export function normalizeAddress(text: string): string {
  const words = text
    .normalize("NFKD")
    .replace(/[ﾌ-ﾍｯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .map((word) => WORD_FORMS[word] ?? word);

  while (words.length > 1) {
    const last = words[words.length - 1]!;
    if (!TRAILING_LOCALITY_WORDS.has(last) && !/^\d{5}$/.test(last)) break;
    words.pop();
  }
  return words.join(" ");
}

function parseSampleData(value: unknown): Map<string, SampleEntry> | null {
  if (!Array.isArray(value) || value.length === 0) return null;

  const byKey = new Map<string, SampleEntry>();
  for (const record of value) {
    if (
      !isRecord(record) ||
      typeof record.label !== "string" ||
      !Array.isArray(record.keys) ||
      record.keys.length === 0 ||
      !isLatitude(record.latitude) ||
      !isLongitude(record.longitude)
    ) {
      return null;
    }

    const entry = { label: record.label, latitude: record.latitude, longitude: record.longitude };
    for (const key of record.keys) {
      const normalized = typeof key === "string" ? normalizeAddress(key) : "";
      // Two entries claiming one key would make the match depend on file order.
      if (normalized === "" || byKey.has(normalized)) return null;
      byKey.set(normalized, entry);
    }
  }
  return byKey;
}

const SAMPLE_ENTRIES = parseSampleData(sampleData);

function configuredNominatimUrl(): string | null {
  const configuredUrl = process.env[NOMINATIM_URL_ENV];
  if (configuredUrl === undefined || configuredUrl === "") return null;

  const url = new URL(configuredUrl);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`${NOMINATIM_URL_ENV} must use HTTP or HTTPS.`);
  }
  return url.toString();
}

function selectedProvider(): { source: "sample" } | { source: "nominatim"; url: string } {
  const url = configuredNominatimUrl();
  if (url) return { source: "nominatim", url };
  if (!SAMPLE_ENTRIES) {
    throw new Error("The local address-lookup sample data is invalid.");
  }
  return { source: "sample" };
}

export function getGeocoderSource(): GeocodeSource {
  return selectedProvider().source;
}

// Never calls the provider: a third party's availability doesn't gate traffic.
export function geocoderHealth(): GeocoderHealth {
  try {
    const provider = selectedProvider();
    return provider.source === "sample"
      ? { source: "sample", status: "ok" }
      : { source: "nominatim", status: "configured" };
  } catch {
    const isConfigured =
      process.env[NOMINATIM_URL_ENV] !== undefined && process.env[NOMINATIM_URL_ENV] !== "";
    return isConfigured
      ? { source: "nominatim", status: "error" }
      : { source: "sample", status: "error" };
  }
}

// Per server instance; see ADR-0016 for why that is enough at this scale.
const cache = new Map<string, { expiresAt: number; match: GeocodeMatch | null }>();
let nextRequestAt = 0;

// Tests only: forget cached results and the request spacing.
export function resetGeocoder(): void {
  cache.clear();
  nextRequestAt = 0;
}

function readCache(key: string): GeocodeMatch | null | undefined {
  const entry = cache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return undefined;
  }
  return entry.match;
}

function writeCache(key: string, match: GeocodeMatch | null): void {
  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, match });
}

// Reserves the next provider slot synchronously, so concurrent lookups are
// spaced too. A request that would queue too long fails instead of waiting.
async function waitForRequestSlot(): Promise<void> {
  const now = Date.now();
  const slot = Math.max(now, nextRequestAt);
  if (slot - now > MAX_QUEUE_WAIT_MS) {
    throw new Error("Address lookup is busy.");
  }
  nextRequestAt = slot + MIN_REQUEST_SPACING_MS;
  if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
}

function parseNominatimResult(value: unknown): GeocodeMatch | null {
  if (!Array.isArray(value)) {
    throw new Error("Nominatim returned an invalid response.");
  }
  if (value.length === 0) return null;

  const [first] = value;
  const latitude = isRecord(first) ? Number(first.lat) : Number.NaN;
  const longitude = isRecord(first) ? Number(first.lon) : Number.NaN;
  if (
    !isRecord(first) ||
    typeof first.display_name !== "string" ||
    !isLatitude(latitude) ||
    !isLongitude(longitude)
  ) {
    throw new Error("Nominatim returned an invalid result.");
  }
  return { source: "nominatim", label: first.display_name, latitude, longitude };
}

async function searchNominatim(baseUrl: string, query: string): Promise<GeocodeMatch | null> {
  const url = new URL(baseUrl);
  url.searchParams.set("q", query);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "1");
  url.searchParams.set("countrycodes", "us");

  await waitForRequestSlot();
  const response = await fetch(url, {
    headers: { Accept: "application/json", "Accept-Language": "en", "User-Agent": USER_AGENT },
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Nominatim request failed with status ${response.status}.`);
  }
  return parseNominatimResult(await response.json());
}

// Resolves an address to one point, or null when nothing matches. Throws on
// provider failure; callers turn that into a generic error.
export async function geocodeAddress(query: string): Promise<GeocodeMatch | null> {
  const provider = selectedProvider();
  if (provider.source === "sample") {
    const entry = SAMPLE_ENTRIES?.get(normalizeAddress(query));
    return entry ? { source: "sample", ...entry } : null;
  }

  const trimmed = query.trim().replace(/\s+/g, " ");
  const key = `${provider.url}\n${trimmed.toLowerCase()}`;
  const cached = readCache(key);
  if (cached !== undefined) return cached;

  const match = await searchNominatim(provider.url, trimmed);
  writeCache(key, match);
  return match;
}
