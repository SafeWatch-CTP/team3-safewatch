// MTA service alerts use GTFS-Realtime; subway stop coordinates come from the
// static GTFS feed. Behavior: docs/specs/incidents/public-feed-ingestion.md.
import axios from "axios";
import { unzipSync } from "fflate";
import protobufjs from "protobufjs";
import { log } from "@project/log";
import type { IngestRecord } from "./types";

const ALERTS_URL = "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/camsys%2Fall-alerts";
const STOPS_URL = "https://web.mta.info/developers/data/nyct/subway/google_transit.zip";
const CACHE_MS = 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20_000;

const GTFS_REALTIME_PROTO = `
syntax = "proto2";
package transit_realtime;

message FeedMessage {
  required FeedHeader header = 1;
  repeated FeedEntity entity = 2;
}

message FeedHeader {
  required string gtfsRealtimeVersion = 1;
  optional uint64 timestamp = 3;
}

message FeedEntity {
  required string id = 1;
  optional bool isDeleted = 2;
  optional Alert alert = 5;
}

message Alert {
  repeated TimeRange activePeriod = 1;
  repeated EntitySelector informedEntity = 5;
  optional TranslatedString headerText = 10;
  optional TranslatedString descriptionText = 11;
}

message TimeRange {
  optional uint64 start = 1;
  optional uint64 end = 2;
}

message EntitySelector {
  optional string stopId = 5;
}

message TranslatedString {
  repeated Translation translation = 1;
}

message Translation {
  required string text = 1;
  optional string language = 2;
}
`;

const FeedMessage = protobufjs.parse(GTFS_REALTIME_PROTO).root.lookupType(
  "transit_realtime.FeedMessage"
);

type BinaryGet = (url: string) => Promise<Uint8Array>;
type Stop = { latitude: number; longitude: number; name: string };
export type MtaStops = ReadonlyMap<string, Stop>;

const defaultBinaryGet: BinaryGet = async (url) => {
  const response = await axios.get<ArrayBuffer>(url, {
    responseType: "arraybuffer",
    timeout: REQUEST_TIMEOUT_MS,
    headers: {
      Accept: "application/x-protobuf, application/zip",
      "User-Agent": "SafeWatch/0.1 (public incident ingestion)",
    },
  });
  return new Uint8Array(response.data);
};

let stopsCache: { expiresAt: number; stops: Map<string, Stop> } | null = null;

type ParsedFeed = {
  header: { gtfsRealtimeVersion: string };
  entity?: ParsedEntity[];
};

type ParsedEntity = {
  id?: string;
  isDeleted?: boolean;
  alert?: ParsedAlert;
};

type ParsedAlert = {
  activePeriod?: { start?: number; end?: number }[];
  informedEntity?: { stopId?: string }[];
  headerText?: { translation?: { text?: string; language?: string }[] };
  descriptionText?: { translation?: { text?: string; language?: string }[] };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseTranslations(value: unknown): ParsedAlert["headerText"] {
  if (!isRecord(value)) return undefined;
  const raw = value.translation;
  if (raw === undefined) return {};
  if (!Array.isArray(raw)) throw new Error("MTA returned invalid alert text.");

  const translation: { text?: string; language?: string }[] = [];
  for (const item of raw) {
    if (!isRecord(item)) throw new Error("MTA returned invalid alert translation.");
    if (item.text !== undefined && typeof item.text !== "string") {
      throw new Error("MTA returned invalid alert translation text.");
    }
    if (item.language !== undefined && typeof item.language !== "string") {
      throw new Error("MTA returned invalid alert language.");
    }
    translation.push({
      ...(typeof item.text === "string" ? { text: item.text } : {}),
      ...(typeof item.language === "string" ? { language: item.language } : {}),
    });
  }
  return { translation };
}

function parseAlert(value: unknown): ParsedAlert {
  if (!isRecord(value)) throw new Error("MTA returned an invalid service alert.");

  const activePeriod: { start?: number; end?: number }[] = [];
  if (value.activePeriod !== undefined) {
    if (!Array.isArray(value.activePeriod)) throw new Error("MTA returned invalid active periods.");
    for (const item of value.activePeriod) {
      if (!isRecord(item)) throw new Error("MTA returned an invalid active period.");
      const start = item.start;
      const end = item.end;
      if ((start !== undefined && typeof start !== "number") || (end !== undefined && typeof end !== "number")) {
        throw new Error("MTA returned invalid active period timestamps.");
      }
      activePeriod.push({
        ...(typeof start === "number" ? { start } : {}),
        ...(typeof end === "number" ? { end } : {}),
      });
    }
  }

  const informedEntity: { stopId?: string }[] = [];
  if (value.informedEntity !== undefined) {
    if (!Array.isArray(value.informedEntity)) throw new Error("MTA returned invalid affected entities.");
    for (const item of value.informedEntity) {
      if (!isRecord(item)) throw new Error("MTA returned an invalid affected entity.");
      if (item.stopId !== undefined && typeof item.stopId !== "string") {
        throw new Error("MTA returned an invalid stop id.");
      }
      informedEntity.push(typeof item.stopId === "string" ? { stopId: item.stopId } : {});
    }
  }

  return {
    ...(value.activePeriod !== undefined ? { activePeriod } : {}),
    ...(value.informedEntity !== undefined ? { informedEntity } : {}),
    ...(value.headerText !== undefined ? { headerText: parseTranslations(value.headerText) } : {}),
    ...(value.descriptionText !== undefined
      ? { descriptionText: parseTranslations(value.descriptionText) }
      : {}),
  };
}

function parseFeed(bytes: Uint8Array): ParsedFeed {
  let decoded: unknown;
  try {
    const message = FeedMessage.decode(bytes);
    decoded = FeedMessage.toObject(message, { longs: Number });
  } catch (err) {
    throw new Error("MTA returned an invalid GTFS-Realtime feed.", { cause: err });
  }

  if (!isRecord(decoded) || !isRecord(decoded.header) || typeof decoded.header.gtfsRealtimeVersion !== "string") {
    throw new Error("MTA returned a GTFS-Realtime feed without a valid header.");
  }
  if (decoded.entity !== undefined && !Array.isArray(decoded.entity)) {
    throw new Error("MTA returned an invalid GTFS-Realtime entity list.");
  }

  const entity: ParsedEntity[] = [];
  for (const item of decoded.entity ?? []) {
    if (!isRecord(item)) throw new Error("MTA returned an invalid GTFS-Realtime entity.");
    if (item.id !== undefined && typeof item.id !== "string") {
      throw new Error("MTA returned an invalid GTFS-Realtime entity id.");
    }
    if (item.isDeleted !== undefined && typeof item.isDeleted !== "boolean") {
      throw new Error("MTA returned an invalid entity deletion flag.");
    }
    entity.push({
      ...(typeof item.id === "string" ? { id: item.id } : {}),
      ...(typeof item.isDeleted === "boolean" ? { isDeleted: item.isDeleted } : {}),
      ...(item.alert !== undefined ? { alert: parseAlert(item.alert) } : {}),
    });
  }

  return {
    header: { gtfsRealtimeVersion: decoded.header.gtfsRealtimeVersion },
    entity,
  };
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        value += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        value += char;
      }
    } else if (char === '"' && value.length === 0) {
      quoted = true;
    } else if (char === ",") {
      row.push(value);
      value = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(value);
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
      value = "";
    } else {
      value += char;
    }
  }

  if (value !== "" || row.length > 0) {
    row.push(value);
    rows.push(row);
  }
  return rows;
}

export function parseMtaStopsCsv(text: string): Map<string, Stop> {
  const rows = parseCsv(text.replace(/^\uFEFF/, ""));
  const header = rows[0];
  if (!header) throw new Error("MTA static GTFS stops file is empty.");
  const columns = new Map(header.map((name, index) => [name, index]));
  const stopId = columns.get("stop_id");
  const stopName = columns.get("stop_name");
  const latitude = columns.get("stop_lat");
  const longitude = columns.get("stop_lon");
  if (stopId === undefined || stopName === undefined || latitude === undefined || longitude === undefined) {
    throw new Error("MTA static GTFS stops file is missing required columns.");
  }

  const stops = new Map<string, Stop>();
  for (const row of rows.slice(1)) {
    const id = row[stopId]?.trim();
    const name = row[stopName]?.trim();
    const lat = Number(row[latitude]);
    const lon = Number(row[longitude]);
    if (
      !id ||
      !name ||
      !Number.isFinite(lat) ||
      lat < -90 ||
      lat > 90 ||
      !Number.isFinite(lon) ||
      lon < -180 ||
      lon > 180
    ) {
      continue;
    }
    stops.set(id, { latitude: lat, longitude: lon, name });
  }
  return stops;
}

async function loadMtaStops(get: BinaryGet, now: Date): Promise<MtaStops> {
  if (stopsCache && stopsCache.expiresAt > now.getTime()) return stopsCache.stops;

  const archive = await get(STOPS_URL);
  const files = unzipSync(archive);
  const stopsFile = Object.entries(files).find(([name]) => /(?:^|\/)stops\.txt$/i.test(name))?.[1];
  if (!stopsFile) throw new Error("MTA static GTFS archive has no stops.txt.");

  const stops = parseMtaStopsCsv(new TextDecoder().decode(stopsFile));
  stopsCache = { expiresAt: now.getTime() + CACHE_MS, stops };
  return stops;
}

function translatedText(value: ParsedAlert["headerText"]): string | undefined {
  const translations = value?.translation ?? [];
  return (
    translations.find((translation) => translation.language?.toLowerCase().startsWith("en") && translation.text)?.text ??
    translations.find((translation) => translation.text)?.text
  );
}

function activeAt(alert: ParsedAlert, nowSeconds: number): boolean {
  const periods = alert.activePeriod ?? [];
  return periods.length === 0 || periods.some((period) =>
    (period.start === undefined || period.start <= nowSeconds) &&
    (period.end === undefined || period.end > nowSeconds)
  );
}

function singleStop(alert: ParsedAlert, stops: MtaStops): Stop | undefined {
  const stopIds = [...new Set((alert.informedEntity ?? [])
    .map((entity) => entity.stopId)
    .filter((id): id is string => Boolean(id)))];
  if (stopIds.length !== 1) return undefined;
  return stops.get(stopIds[0]!);
}

function recordsFromFeed(feed: ParsedFeed, stops: MtaStops, now: Date): IngestRecord[] {
  const records: IngestRecord[] = [];
  for (const entity of feed.entity ?? []) {
    if (!entity.id || entity.isDeleted || !entity.alert || !activeAt(entity.alert, now.getTime() / 1000)) {
      continue;
    }

    const header = translatedText(entity.alert.headerText);
    const description = translatedText(entity.alert.descriptionText);
    const title = (header ?? description?.split(/\r?\n/, 1)[0])?.trim();
    if (!title) throw new Error(`MTA alert ${entity.id} has no title or description.`);

    const stop = singleStop(entity.alert, stops);
    const start = entity.alert.activePeriod?.find((period) => period.start !== undefined)?.start;
    records.push({
      externalId: `mta:${entity.id}`,
      source: "mta",
      title: title.slice(0, 100),
      description: description || undefined,
      category: "TRAFFIC_HAZARD",
      severity: "LOW",
      status: "ACTIVE",
      latitude: stop?.latitude ?? null,
      longitude: stop?.longitude ?? null,
      address: stop?.name,
      createdAt: start === undefined ? now : new Date(start * 1000),
    });
  }
  return records;
}

export function parseMtaRecords(bytes: Uint8Array, stops: MtaStops = new Map(), now = new Date()): IngestRecord[] {
  return recordsFromFeed(parseFeed(bytes), stops, now);
}

export async function fetchMtaRecords(get: BinaryGet = defaultBinaryGet, now = new Date()): Promise<IngestRecord[]> {
  const feed = parseFeed(await get(ALERTS_URL));
  let stops: MtaStops = new Map();
  try {
    stops = await loadMtaStops(get, now);
  } catch (err) {
    log.warn({ err: String(err) }, "mta: stop lookup failed — alerts will be feed-only");
  }
  return recordsFromFeed(feed, stops, now);
}

export function clearMtaStopsCache(): void {
  stopsCache = null;
}
