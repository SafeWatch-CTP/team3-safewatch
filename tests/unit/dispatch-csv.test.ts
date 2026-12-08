import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DISPATCH_CODES,
  loadDispatchCalls,
  parseCsv,
  parseUpdates,
} from "../../apps/migrate/src/dispatch-csv";

const FIXTURE = path.resolve(
  import.meta.dirname,
  "../../apps/migrate/src/data/ny-dispatch-calls.csv"
);

const HEADER =
  "externalId,code,minutesAgo,latitude,longitude,address,locality,transcript,updates";

function csv(...rows: string[]) {
  return [HEADER, ...rows].join("\n");
}

describe("parseCsv", () => {
  it("keeps commas that sit inside a quoted field", () => {
    const [row] = parseCsv('a,"one, two, three",b');

    expect(row).toEqual(["a", "one, two, three", "b"]);
  });

  it("reads a doubled quote as one literal quote", () => {
    const [row] = parseCsv('a,"he said ""stop""",b');

    expect(row).toEqual(["a", 'he said "stop"', "b"]);
  });

  it("keeps a newline that sits inside a quoted field", () => {
    const rows = parseCsv('a,"line one\nline two"\nc,d');

    expect(rows).toEqual([["a", "line one\nline two"], ["c", "d"]]);
  });

  it("reads the last row when the file has no trailing newline", () => {
    expect(parseCsv("a,b\nc,d")).toHaveLength(2);
  });

  it("drops blank lines rather than yielding empty rows", () => {
    expect(parseCsv("a,b\n\n\nc,d")).toHaveLength(2);
  });
});

describe("parseUpdates", () => {
  it("splits on the pipe and separates the minute offset from the message", () => {
    expect(parseUpdates("12:Units on scene. | 25:One in custody.")).toEqual([
      { minutesAfter: 12, message: "Units on scene." },
      { minutesAfter: 25, message: "One in custody." },
    ]);
  });

  it("keeps a colon that appears inside the message", () => {
    expect(parseUpdates("5:Note: suspect fled north.")).toEqual([
      { minutesAfter: 5, message: "Note: suspect fled north." },
    ]);
  });

  it("returns nothing for an empty cell", () => {
    expect(parseUpdates("")).toEqual([]);
    expect(parseUpdates("   ")).toEqual([]);
  });

  it("rejects an entry with no minute prefix", () => {
    expect(() => parseUpdates("Units on scene.")).toThrow(/minutes:/);
  });

  it("rejects a non-numeric minute prefix", () => {
    expect(() => parseUpdates("soon:Units on scene.")).toThrow(/non-numeric/);
  });
});

describe("loadDispatchCalls", () => {
  it("takes category and severity from the code, never from the transcript", () => {
    const [call] = loadDispatchCalls(
      csv('X-1,10-30,18,40.8,-73.9,W 116 St,MANHATTAN,"A quiet noise complaint, nothing serious.",')
    );

    // The transcript describes something minor; the code says robbery in
    // progress. The code wins, which is the whole point of the split.
    expect(call.category).toBe("CRIME");
    expect(call.severity).toBe("HIGH");
    expect(call.label).toBe("Robbery in progress");
  });

  it("rejects a code that is not in the table", () => {
    expect(() =>
      loadDispatchCalls(csv("X-2,10-99,5,40.8,-73.9,Somewhere,QUEENS,Transcript,"))
    ).toThrow(/Unknown CAD code "10-99"/);
  });

  it("rejects a row whose coordinates are not numbers", () => {
    expect(() =>
      loadDispatchCalls(csv("X-3,10-30,5,north,-73.9,Somewhere,QUEENS,Transcript,"))
    ).toThrow(/Non-numeric/);
  });

  it("rejects a row with an unquoted comma, instead of truncating it", () => {
    // The updates cell holds a comma but no quotes, so it splits into two
    // columns. Without the guard this parses "fine" and loses the second half.
    expect(() =>
      loadDispatchCalls(
        csv("X-5,10-30,5,40.8,-73.9,A St,QUEENS,Transcript,8:Units on scene, canvassing north.")
      )
    ).toThrow(/has 10 columns, expected 9/);
  });

  it("rejects a header whose columns are out of order", () => {
    const swapped = "code,externalId,minutesAgo,latitude,longitude,address,locality,transcript,updates";

    expect(() => loadDispatchCalls(`${swapped}\nX-4,10-30,5,40.8,-73.9,A,QUEENS,T,`)).toThrow(
      /column 0 should be "externalId"/
    );
  });
});

describe("the checked-in New York fixture", () => {
  const calls = loadDispatchCalls(readFileSync(FIXTURE, "utf8"));

  it("parses every row", () => {
    expect(calls.length).toBeGreaterThanOrEqual(20);
  });

  it("gives every call a unique externalId, so re-seeding cannot collide", () => {
    expect(new Set(calls.map((c) => c.externalId)).size).toBe(calls.length);
  });

  it("covers all five boroughs and reaches beyond the city", () => {
    const localities = new Set(calls.map((c) => c.locality));

    for (const borough of ["MANHATTAN", "BROOKLYN", "QUEENS", "BRONX", "STATEN_ISLAND"]) {
      expect(localities.has(borough)).toBe(true);
    }

    // The point of the rest of the state: a map centred anywhere in New York
    // should have something on it, not only the city.
    expect(localities.size).toBeGreaterThan(20);
  });

  it("puts every call inside the New York State bounding box", () => {
    for (const call of calls) {
      expect(call.latitude).toBeGreaterThan(40.4);
      expect(call.latitude).toBeLessThan(45.1);
      expect(call.longitude).toBeGreaterThan(-79.8);
      expect(call.longitude).toBeLessThan(-71.8);
    }
  });

  it("gives every call a transcript long enough for an AI brief to be worth running", () => {
    for (const call of calls) {
      expect(call.transcript.length).toBeGreaterThanOrEqual(200);
    }
  });

  it("is mostly crime, which is the gap this fixture fills", () => {
    const crime = calls.filter((c) => c.category === "CRIME");

    expect(crime.length / calls.length).toBeGreaterThan(0.5);
  });

  it("covers more than one severity and more than one category", () => {
    expect(new Set(calls.map((c) => c.severity)).size).toBeGreaterThan(2);
    expect(new Set(calls.map((c) => c.category)).size).toBeGreaterThan(2);
  });

  it("orders each call's updates after the call itself", () => {
    for (const call of calls) {
      for (const update of call.updates) {
        expect(update.minutesAfter).toBeGreaterThan(0);
      }
    }
  });

  it("has every row at exactly nine columns, so no cell is silently truncated", () => {
    const rows = parseCsv(readFileSync(FIXTURE, "utf8"));

    for (const row of rows) expect(row).toHaveLength(9);
  });

  it("keeps every update the fixture declares", () => {
    const declared = readFileSync(FIXTURE, "utf8")
      .split("\n")
      .slice(1)
      .filter((line) => line.trim())
      .reduce((total, line) => total + (line.match(/\b\d+:/g)?.length ?? 0), 0);

    expect(calls.reduce((total, c) => total + c.updates.length, 0)).toBe(declared);
  });

  it("uses only codes the table defines", () => {
    for (const call of calls) {
      expect(DISPATCH_CODES[call.code]).toBeDefined();
    }
  });
});
