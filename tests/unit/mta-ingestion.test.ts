import { afterEach, describe, expect, it } from "vitest";
import {
  clearMtaStopsCache,
  fetchMtaRecords,
  parseMtaRecords,
  parseMtaStopsCsv,
} from "../../apps/worker/src/ingest/mta";

const encoder = new TextEncoder();

function varint(value: number): number[] {
  const bytes: number[] = [];
  let remaining = value;
  while (remaining > 127) {
    bytes.push((remaining & 0x7f) | 0x80);
    remaining = Math.floor(remaining / 128);
  }
  bytes.push(remaining);
  return bytes;
}

function fieldBytes(field: number, value: Uint8Array): number[] {
  return [...varint((field << 3) | 2), ...varint(value.length), ...value];
}

function fieldString(field: number, value: string): number[] {
  return fieldBytes(field, encoder.encode(value));
}

function fieldNumber(field: number, value: number): number[] {
  return [...varint(field << 3), ...varint(value)];
}

function translated(text: string, language = "en"): Uint8Array {
  const translation = new Uint8Array([
    ...fieldString(1, text),
    ...fieldString(2, language),
  ]);
  return new Uint8Array(fieldBytes(1, translation));
}

function alertEntity({
  id = "mta-alert-1",
  title = "Service disruption at 42 St",
  description = "Use another station.",
  stopIds = ["A24"],
  start = 1_798_000_000,
  end = 1_800_000_000,
}: {
  id?: string;
  title?: string;
  description?: string;
  stopIds?: string[];
  start?: number;
  end?: number;
} = {}): Uint8Array {
  const periods = new Uint8Array([
    ...fieldNumber(1, start),
    ...fieldNumber(2, end),
  ]);
  const informedEntities = stopIds.flatMap((stopId) =>
    fieldBytes(5, new Uint8Array(fieldString(5, stopId)))
  );
  const alert = new Uint8Array([
    ...fieldBytes(1, periods),
    ...informedEntities,
    ...fieldBytes(10, translated(title)),
    ...fieldBytes(11, translated(description)),
  ]);
  const entity = new Uint8Array([
    ...fieldString(1, id),
    ...fieldBytes(5, alert),
  ]);
  const header = new Uint8Array(fieldString(1, "2.0"));
  return new Uint8Array([
    ...fieldBytes(1, header),
    ...fieldBytes(2, entity),
  ]);
}

const NOW = new Date("2026-12-11T12:00:00.000Z");
const ACTIVE_START = Math.floor(NOW.getTime() / 1000) - 300;
const ACTIVE_END = Math.floor(NOW.getTime() / 1000) + 600;
const STOP = { latitude: 40.754, longitude: -73.984, name: "42 St" };

afterEach(() => clearMtaStopsCache());

describe("MTA GTFS-Realtime ingestion", () => {
  it("maps an active stop-specific alert and prefers English text", () => {
    const bytes = alertEntity({ start: ACTIVE_START, end: ACTIVE_END });
    const records = parseMtaRecords(bytes, new Map([["A24", STOP]]), NOW);

    expect(records).toEqual([
      {
        externalId: "mta:mta-alert-1",
        source: "mta",
        title: "Service disruption at 42 St",
        description: "Use another station.",
        category: "TRAFFIC_HAZARD",
        severity: "LOW",
        status: "ACTIVE",
        latitude: STOP.latitude,
        longitude: STOP.longitude,
        address: STOP.name,
        createdAt: new Date(ACTIVE_START * 1000),
      },
    ]);
  });

  it("keeps route-wide alerts in the feed without inventing map coordinates", () => {
    const records = parseMtaRecords(
      alertEntity({ stopIds: [], start: ACTIVE_START, end: ACTIVE_END }),
      new Map([["A24", STOP]]),
      NOW
    );

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ latitude: null, longitude: null, address: undefined });
  });

  it("does not pin an alert that applies to multiple distinct stops", () => {
    const records = parseMtaRecords(
      alertEntity({ stopIds: ["A24", "A25"], start: ACTIVE_START, end: ACTIVE_END }),
      new Map([
        ["A24", STOP],
        ["A25", { latitude: 40.75, longitude: -73.99, name: "34 St" }],
      ]),
      NOW
    );

    expect(records[0]).toMatchObject({ latitude: null, longitude: null });
  });

  it("excludes alerts outside their active period", () => {
    const expired = alertEntity({ start: ACTIVE_START - 3600, end: ACTIVE_START - 1 });
    const future = alertEntity({ id: "future", start: ACTIVE_END + 1, end: ACTIVE_END + 3600 });

    expect(parseMtaRecords(new Uint8Array([...expired, ...future]), new Map(), NOW)).toEqual([]);
  });

  it("parses quoted GTFS stop names and ignores invalid coordinates", () => {
    const stops = parseMtaStopsCsv(
      'stop_id,stop_name,stop_lat,stop_lon\r\nA24,"42 St, Bryant Park",40.754,-73.984\r\nA25,Bad,NaN,-73.99\r\n'
    );

    expect(stops).toEqual(new Map([["A24", { latitude: 40.754, longitude: -73.984, name: "42 St, Bryant Park" }]]));
  });

  it("keeps alerts feed-only when the optional station archive is unavailable", async () => {
    const bytes = alertEntity({ start: ACTIVE_START, end: ACTIVE_END });
    const records = await fetchMtaRecords(async (url) => {
      if (url.includes("all-alerts")) return bytes;
      throw new Error("archive unavailable");
    }, NOW);

    expect(records[0]).toMatchObject({ latitude: null, longitude: null });
  });

  it("rejects malformed protobuf instead of treating the feed as empty", () => {
    expect(() => parseMtaRecords(new Uint8Array([0xff, 0xff]), new Map(), NOW)).toThrow(
      "MTA returned an invalid GTFS-Realtime feed."
    );
  });
});
