// Address lookup seam (ADR-0016): a bundled NYC fixture by default, a
// Photon-compatible /api endpoint when GEOCODER_PHOTON_URL is set. It serves
// both the type-ahead suggestions and "Find".
// Behavior: docs/specs/location/user-location.md.
import sampleData from "./data/nyc-geocode-sample.json";

export type GeocodeSource = "sample" | "photon";

export type GeocodeResult = { label: string; latitude: number; longitude: number };

export type GeocodeResults = { source: GeocodeSource; results: GeocodeResult[] };

export type GeocodeNear = { latitude: number; longitude: number };

export type GeocoderHealth =
  | { source: "sample"; status: "ok" | "error" }
  | { source: "photon"; status: "configured" | "error" };

const PHOTON_URL_ENV = "GEOCODER_PHOTON_URL";
const USER_AGENT = "SafeWatch/0.1 (address lookup)";
export const MAX_RESULTS = 5;
// Asked for more than shown, since non-US results are dropped afterwards.
const PROVIDER_LIMIT = 10;
// Fair use on the public instance (ADR-0016). Spacing wait plus request time
// stays under the browser's 10 s timeout, so the user gets the route's error
// rather than a client-side timeout.
const MIN_REQUEST_SPACING_MS = 200;
const MAX_QUEUE_WAIT_MS = 2_000;
const REQUEST_TIMEOUT_MS = 6_000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 1_000;

const WORD_FORMS: Record<string, string> = {
  avenue: "ave",
  av: "ave",
  street: "st",
  east: "e",
  west: "w",
  fifth: "5th",
};
// As Photon names them in `district`.
const NYC_BOROUGHS = new Set(["Manhattan", "Brooklyn", "Queens", "The Bronx", "Staten Island"]);
const TRAILING_LOCALITY_WORDS =new Set(["new", "york", "ny", "nyc", "manhattan", "brooklyn", "usa", "us"]);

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
    .replace(/[̀-ͯ]/g, "")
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

type SampleEntry = GeocodeResult & { keys: string[] };

function parseSampleData(value: unknown): SampleEntry[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;

  const entries: SampleEntry[] = [];
  const seenKeys = new Set<string>();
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

    const keys: string[] = [];
    for (const key of record.keys) {
      const normalized = typeof key === "string" ? normalizeAddress(key) : "";
      // Two entries claiming one key would make the order depend on the file.
      if (normalized === "" || seenKeys.has(normalized)) return null;
      seenKeys.add(normalized);
      keys.push(normalized);
    }
    entries.push({ label: record.label, latitude: record.latitude, longitude: record.longitude, keys });
  }
  return entries;
}

const SAMPLE_ENTRIES = parseSampleData(sampleData);

function searchSample(entries: SampleEntry[], query: string): GeocodeResult[] {
  const normalized = normalizeAddress(query);
  if (normalized === "") return [];
  return entries
    .filter((entry) => entry.keys.some((key) => key.startsWith(normalized)))
    .slice(0, MAX_RESULTS)
    .map(({ label, latitude, longitude }) => ({ label, latitude, longitude }));
}

function configuredPhotonUrl(): string | null {
  const configuredUrl = process.env[PHOTON_URL_ENV];
  if (configuredUrl === undefined || configuredUrl === "") return null;

  const url = new URL(configuredUrl);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`${PHOTON_URL_ENV} must use HTTP or HTTPS.`);
  }
  return url.toString();
}

function selectedProvider(): { source: "sample"; entries: SampleEntry[] } | { source: "photon"; url: string } {
  const url = configuredPhotonUrl();
  if (url) return { source: "photon", url };
  if (!SAMPLE_ENTRIES) {
    throw new Error("The local address-lookup sample data is invalid.");
  }
  return { source: "sample", entries: SAMPLE_ENTRIES };
}

// Never calls the provider: a third party's availability doesn't gate traffic.
export function geocoderHealth(): GeocoderHealth {
  try {
    const provider = selectedProvider();
    return provider.source === "sample"
      ? { source: "sample", status: "ok" }
      : { source: "photon", status: "configured" };
  } catch {
    const isConfigured =
      process.env[PHOTON_URL_ENV] !== undefined && process.env[PHOTON_URL_ENV] !== "";
    return isConfigured ? { source: "photon", status: "error" } : { source: "sample", status: "error" };
  }
}

// Per server instance; see ADR-0016 for why that is enough at this scale.
const cache = new Map<string, { expiresAt: number; results: GeocodeResult[] }>();
let nextRequestAt = 0;

// Tests only: forget cached results and the request spacing.
export function resetGeocoder(): void {
  cache.clear();
  nextRequestAt = 0;
}

function readCache(key: string): GeocodeResult[] | undefined {
  const entry = cache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return undefined;
  }
  return entry.results;
}

function writeCache(key: string, results: GeocodeResult[]): void {
  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, results });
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

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

// Photon returns Queens numbers as "71 09"; they are written "71-09".
function houseNumber(properties: Record<string, unknown>): string | null {
  const value = text(properties.housenumber);
  return value ? value.replace(/^(\d+)[\s-]+(\d+)$/, "$1-$2") : null;
}

// "7109 park ave" -> { typed: "7109", hyphenated: "71-09", query: "71-09 park ave" }.
// Queens numbers end in a two-digit part; 3-digit numbers are left alone
// because too many ordinary addresses start that way.
function queensVariant(query: string): { typed: string; hyphenated: string; query: string } | null {
  const match = /^(\d{2,3})(\d{2})(\s+\S.*)$/.exec(query);
  if (!match) return null;
  const [, head, tail, rest] = match;
  const hyphenated = `${head}-${tail}`;
  return { typed: `${head}${tail}`, hyphenated, query: `${hyphenated}${rest}` };
}

// "Empire State Building, 350 5th Avenue, Manhattan, New York 10118" from
// Photon's separate name / address properties.
export function photonLabel(properties: Record<string, unknown>): string | null {
  const street = [houseNumber(properties), text(properties.street)].filter(Boolean).join(" ");
  const name = text(properties.name);
  const city = text(properties.city);
  const district = text(properties.district);
  // Every NYC address has the city "New York"; the borough tells them apart.
  const borough = city === "New York" && district && NYC_BOROUGHS.has(district) ? district : null;
  const locality = borough ?? city ?? district ?? text(properties.county);
  const region = [text(properties.state), text(properties.postcode)].filter(Boolean).join(" ");
  const parts = [name !== street ? name : null, street || null, locality, region || null].filter(
    (part): part is string => part !== null
  );
  return parts.length > 0 ? parts.join(", ") : null;
}

type PhotonCandidate = GeocodeResult & { houseNumber: string | null };

// Every usable US result, in provider order; the caller caps the list.
function parsePhotonResults(value: unknown): PhotonCandidate[] {
  if (!isRecord(value) || !Array.isArray(value.features)) {
    throw new Error("Photon returned an invalid response.");
  }

  const results: PhotonCandidate[] = [];
  const seen = new Set<string>();
  for (const feature of value.features) {
    if (!isRecord(feature) || !isRecord(feature.properties) || !isRecord(feature.geometry)) continue;
    const { properties, geometry } = feature;
    // countrycode is also sent as a filter; this holds if an instance ignores it.
    if (typeof properties.countrycode !== "string" || properties.countrycode.toUpperCase() !== "US") continue;

    const coordinates = Array.isArray(geometry.coordinates) ? geometry.coordinates : [];
    const [longitude, latitude] = coordinates; // GeoJSON order
    const label = photonLabel(properties);
    if (!label || !isLatitude(latitude) || !isLongitude(longitude) || seen.has(label)) continue;

    seen.add(label);
    results.push({ label, latitude, longitude, houseNumber: houseNumber(properties) });
  }
  return results;
}

// Exact hyphenated matches, then exact typed matches, then the rest of the
// typed search, then the rest of the hyphenated search (spec: Behavior).
function mergeQueensResults(
  typedResults: PhotonCandidate[],
  hyphenatedResults: PhotonCandidate[],
  variant: { typed: string; hyphenated: string }
): PhotonCandidate[] {
  const all = [...hyphenatedResults, ...typedResults];
  return [
    ...all.filter((result) => result.houseNumber === variant.hyphenated),
    ...all.filter((result) => result.houseNumber === variant.typed),
    ...typedResults,
    ...hyphenatedResults,
  ];
}

function toResults(candidates: PhotonCandidate[]): GeocodeResult[] {
  const results: GeocodeResult[] = [];
  const seen = new Set<string>();
  for (const { label, latitude, longitude } of candidates) {
    if (seen.has(label)) continue;
    seen.add(label);
    results.push({ label, latitude, longitude });
    if (results.length === MAX_RESULTS) break;
  }
  return results;
}

// About 10 km: enough to rank nearby places first without sending the
// provider the user's exact position.
function roundForBias(value: number): number {
  return Math.round(value * 10) / 10;
}

async function searchPhoton(baseUrl: string, query: string, near: GeocodeNear | null): Promise<PhotonCandidate[]> {
  const url = new URL(baseUrl);
  url.searchParams.set("q", query);
  url.searchParams.set("limit", String(PROVIDER_LIMIT));
  url.searchParams.set("lang", "en");
  url.searchParams.set("countrycode", "US");
  if (near) {
    url.searchParams.set("lat", String(near.latitude));
    url.searchParams.set("lon", String(near.longitude));
  }

  await waitForRequestSlot();
  const response = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": USER_AGENT },
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Photon request failed with status ${response.status}.`);
  }
  return parsePhotonResults(await response.json());
}

// Up to MAX_RESULTS places for the text, best first; an empty list when
// nothing matches. Throws on provider failure; callers turn that into a
// generic error.
export async function searchAddresses(query: string, near?: GeocodeNear): Promise<GeocodeResults> {
  const provider = selectedProvider();
  if (provider.source === "sample") {
    return { source: "sample", results: searchSample(provider.entries, query) };
  }

  const trimmed = query.trim().replace(/\s+/g, " ");
  const bias = near
    ? { latitude: roundForBias(near.latitude), longitude: roundForBias(near.longitude) }
    : null;
  const key = [provider.url, trimmed.toLowerCase(), bias?.latitude ?? "", bias?.longitude ?? ""].join("\n");
  const cached = readCache(key);
  if (cached) return { source: "photon", results: cached };

  const variant = queensVariant(trimmed);
  let candidates: PhotonCandidate[];
  if (variant) {
    // Either failing fails the lookup (spec: Behavior).
    const [typedResults, hyphenatedResults] = await Promise.all([
      searchPhoton(provider.url, trimmed, bias),
      searchPhoton(provider.url, variant.query, bias),
    ]);
    candidates = mergeQueensResults(typedResults, hyphenatedResults, variant);
  } else {
    candidates = await searchPhoton(provider.url, trimmed, bias);
  }
  const results = toResults(candidates);
  writeCache(key, results);
  return { source: "photon", results };
}
