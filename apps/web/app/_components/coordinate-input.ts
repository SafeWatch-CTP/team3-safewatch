// Reads a point from text typed or pasted into the address field: a
// "lat, lon" pair or a Google / Apple / OpenStreetMap / geo: link. Runs in
// the browser; nothing is fetched, so short links are refused rather than
// followed. Behavior: docs/specs/location/user-location.md (Coordinates and
// map links in the address field).
import { updateLocationSchema } from "@project/domain/src/zod_schemas/location";
import type { Coordinates } from "./device-location";

export type CoordinateInput =
  | { kind: "coordinates"; coordinates: Coordinates }
  | { kind: "invalid"; message: string };

type Pair = [number, number];

export const SHORT_LINK_MESSAGE =
  "Short links can't be read here. Open the link, then copy the coordinates or the full link from the address bar.";
export const NO_COORDINATES_MESSAGE =
  "This link has no coordinates in it. Paste coordinates like 40.7484, -73.9857, or type the address.";

// Typed text needs a decimal point in both numbers, so "71 09" (a Queens
// house number being typed) stays an address.
const TYPED_PAIR = /^([-+]?\d{1,3}\.\d+)\s*(?:,\s*|\s+)([-+]?\d{1,3}\.\d+)$/;
// Inside links the numbers may be whole: "ll=40.7,-74".
const NUMBER = String.raw`[-+]?\d{1,3}(?:\.\d+)?`;
const LINK_PAIR = new RegExp(`^\\s*(${NUMBER})\\s*,\\s*(${NUMBER})\\s*$`);
const GOOGLE_PIN = new RegExp(`!3d(${NUMBER})!4d(${NUMBER})`);
const GOOGLE_VIEW = new RegExp(`@(${NUMBER}),(${NUMBER})`);
const OSM_HASH = new RegExp(`map=\\d+(?:\\.\\d+)?/(${NUMBER})/(${NUMBER})`);
const GEO_URI = new RegExp(`^geo:(${NUMBER}),(${NUMBER})`, "i");

function pair(match: RegExpExecArray | null): Pair | null {
  return match ? [Number(match[1]), Number(match[2])] : null;
}

function firstParam(url: URL, names: string[]): Pair | null {
  for (const name of names) {
    const found = pair(LINK_PAIR.exec(url.searchParams.get(name) ?? ""));
    if (found) return found;
  }
  return null;
}

function isGoogleMaps(url: URL): boolean {
  const google = /(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$/.test(url.hostname);
  return google && (url.hostname.startsWith("maps.") || url.pathname.startsWith("/maps"));
}

// The place's own pin first; "@lat,lon" is only where the view was centred.
function fromGoogle(url: URL): Pair | null {
  return (
    pair(GOOGLE_PIN.exec(url.pathname + url.search)) ??
    firstParam(url, ["q", "query", "ll", "center"]) ??
    pair(GOOGLE_VIEW.exec(url.pathname))
  );
}

function fromApple(url: URL): Pair | null {
  return firstParam(url, ["coordinate", "ll", "q", "sll"]);
}

function fromOpenStreetMap(url: URL): Pair | null {
  const lat = url.searchParams.get("mlat");
  const lon = url.searchParams.get("mlon");
  if (lat !== null && lon !== null) {
    const marker = pair(LINK_PAIR.exec(`${lat},${lon}`));
    if (marker) return marker;
  }
  return pair(OSM_HASH.exec(url.hash));
}

function fromLink(text: string): Pair | "short" | "none" {
  const geo = pair(GEO_URI.exec(text));
  if (geo) return geo;
  if (/^geo:/i.test(text)) return "none";

  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return "none";
  }
  const host = url.hostname.toLowerCase();
  if (host === "goo.gl" || host === "maps.app.goo.gl") return "short";

  const found = isGoogleMaps(url)
    ? fromGoogle(url)
    : host === "maps.apple.com"
      ? fromApple(url)
      : host === "openstreetmap.org" || host.endsWith(".openstreetmap.org")
        ? fromOpenStreetMap(url)
        : null;
  return found ?? "none";
}

// null means the text is an address to look up. Otherwise it is a point, or
// a reason the coordinates or link can't be used.
export function readCoordinateInput(text: string): CoordinateInput | null {
  const trimmed = text.trim();
  let found: Pair;

  if (/^(https?:\/\/|geo:)/i.test(trimmed)) {
    const result = fromLink(trimmed);
    if (result === "short") return { kind: "invalid", message: SHORT_LINK_MESSAGE };
    if (result === "none") return { kind: "invalid", message: NO_COORDINATES_MESSAGE };
    found = result;
  } else {
    const typed = pair(TYPED_PAIR.exec(trimmed));
    if (!typed) return null;
    found = typed;
  }

  const parsed = updateLocationSchema.safeParse({ latitude: found[0], longitude: found[1] });
  return parsed.success
    ? { kind: "coordinates", coordinates: parsed.data }
    : { kind: "invalid", message: parsed.error.issues[0]?.message ?? "Check the coordinates." };
}
