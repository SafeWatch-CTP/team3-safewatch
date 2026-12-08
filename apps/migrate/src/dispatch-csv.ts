/**
 * FAKE CAD DISPATCH FEED (local demo data)
 *
 * Reads apps/migrate/src/data/ny-dispatch-calls.csv — hand-authored New York
 * State dispatch calls, every NYC borough plus Long Island, the Hudson
 * Valley, the Capital Region, Central and Western New York and the North
 * Country, used to fill a development database with incidents that have real
 * prose in them. Nothing here runs in production.
 *
 * The split is deliberate: the CAD code decides category and severity
 * through the table below, so those are deterministic and testable, while
 * the transcript is only ever prose. An AI parse step (see
 * docs/specs/incidents/ai-incident-summary.md) can later write a better
 * title and description from the transcript without being trusted to
 * classify anything.
 *
 * The codes are representative of NYPD radio convention, not an
 * authoritative code list. They exist so the mapping has a realistic shape.
 */

export type IncidentCategory =
  | "CRIME"
  | "FIRE"
  | "MEDICAL"
  | "SEVERE_WEATHER"
  | "TRAFFIC_HAZARD"
  | "CIVIL_UNREST"
  | "OTHER";

export type IncidentSeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type DispatchCode = {
  label: string;
  category: IncidentCategory;
  severity: IncidentSeverity;
};

/** The one place a CAD code becomes a category and a severity. */
export const DISPATCH_CODES: Record<string, DispatchCode> = {
  // Crime
  "10-10": { label: "Suspicious person or activity", category: "CRIME", severity: "LOW" },
  "10-11": { label: "Criminal mischief", category: "CRIME", severity: "LOW" },
  "10-13": { label: "Officer needs assistance", category: "CRIME", severity: "CRITICAL" },
  "10-20": { label: "Burglary, past", category: "CRIME", severity: "MEDIUM" },
  "10-21": { label: "Burglary in progress", category: "CRIME", severity: "HIGH" },
  "10-24": { label: "Assault, past", category: "CRIME", severity: "MEDIUM" },
  "10-26": { label: "Fraud or scam, past", category: "CRIME", severity: "LOW" },
  "10-27": { label: "Trespassing", category: "CRIME", severity: "LOW" },
  "10-28": { label: "Harassment", category: "CRIME", severity: "LOW" },
  "10-30": { label: "Robbery in progress", category: "CRIME", severity: "HIGH" },
  "10-32": { label: "Robbery, past", category: "CRIME", severity: "MEDIUM" },
  "10-34": { label: "Assault in progress", category: "CRIME", severity: "HIGH" },
  "10-37": { label: "Suspicious vehicle", category: "CRIME", severity: "LOW" },
  "10-39": { label: "Larceny, past", category: "CRIME", severity: "LOW" },
  "10-50": { label: "Disorderly group", category: "CRIME", severity: "LOW" },
  "10-52": { label: "Dispute", category: "CRIME", severity: "LOW" },
  "10-59": { label: "Commercial alarm", category: "CRIME", severity: "LOW" },
  "10-62": { label: "Larceny from a vehicle", category: "CRIME", severity: "LOW" },
  "10-70": { label: "Larceny in progress", category: "CRIME", severity: "LOW" },
  DOMESTIC: { label: "Domestic dispute in progress", category: "CRIME", severity: "HIGH" },
  GLA: { label: "Stolen vehicle", category: "CRIME", severity: "MEDIUM" },
  SHOTS: { label: "Shots fired", category: "CRIME", severity: "CRITICAL" },
  STAB: { label: "Stabbing", category: "CRIME", severity: "CRITICAL" },
  WEAPON: { label: "Weapon displayed", category: "CRIME", severity: "HIGH" },

  // Traffic
  "10-51": { label: "Disabled vehicle in the roadway", category: "TRAFFIC_HAZARD", severity: "LOW" },
  "10-53": { label: "Vehicle accident", category: "TRAFFIC_HAZARD", severity: "MEDIUM" },
  "10-53I": { label: "Vehicle accident with injuries", category: "TRAFFIC_HAZARD", severity: "HIGH" },
  "10-53M": { label: "Multiple vehicle accident", category: "TRAFFIC_HAZARD", severity: "HIGH" },
  DWI: { label: "Intoxicated driver reported", category: "TRAFFIC_HAZARD", severity: "HIGH" },
  TREE: { label: "Roadway blocked by a downed tree", category: "TRAFFIC_HAZARD", severity: "MEDIUM" },

  // Medical
  "10-54": { label: "Ambulance case", category: "MEDICAL", severity: "MEDIUM" },
  "10-54U": { label: "Ambulance case, unconscious", category: "MEDICAL", severity: "CRITICAL" },
  EDP: { label: "Person in mental health crisis", category: "MEDICAL", severity: "HIGH" },
  OD: { label: "Suspected overdose", category: "MEDICAL", severity: "CRITICAL" },

  // Fire
  "10-74": { label: "Fire alarm activation", category: "FIRE", severity: "LOW" },
  "10-75": { label: "Structural fire", category: "FIRE", severity: "HIGH" },
  "10-75I": { label: "Structural fire with occupants inside", category: "FIRE", severity: "CRITICAL" },
  "10-76": { label: "Vehicle fire", category: "FIRE", severity: "MEDIUM" },
  "10-77": { label: "Brush fire", category: "FIRE", severity: "MEDIUM" },
  "10-78": { label: "Odor of gas", category: "FIRE", severity: "HIGH" },

  // Severe weather
  FLOOD: { label: "Flooding", category: "SEVERE_WEATHER", severity: "HIGH" },
  ICE: { label: "Ice accumulation", category: "SEVERE_WEATHER", severity: "MEDIUM" },
  SNOW: { label: "Heavy snow and low visibility", category: "SEVERE_WEATHER", severity: "HIGH" },
  WIND: { label: "High wind damage", category: "SEVERE_WEATHER", severity: "MEDIUM" },

  // Civil unrest
  "10-85": { label: "Large disorderly group", category: "CIVIL_UNREST", severity: "MEDIUM" },
  "10-86": { label: "Crowd control at a planned event", category: "CIVIL_UNREST", severity: "LOW" },

  // Other
  "10-66": { label: "Missing person", category: "OTHER", severity: "MEDIUM" },
  "10-66C": { label: "Missing child", category: "OTHER", severity: "CRITICAL" },
  "10-67": { label: "Dangerous animal", category: "OTHER", severity: "LOW" },
  "10-80": { label: "Water main break", category: "OTHER", severity: "MEDIUM" },
  COLLAPSE: { label: "Partial structural collapse", category: "OTHER", severity: "HIGH" },
  WIRES: { label: "Downed power lines", category: "OTHER", severity: "HIGH" },
};

export type DispatchUpdate = {
  /** Minutes after the call came in. */
  minutesAfter: number;
  message: string;
};

export type DispatchCall = {
  externalId: string;
  code: string;
  label: string;
  category: IncidentCategory;
  severity: IncidentSeverity;
  /** How long before "now" the call came in. Relative, so re-seeding is fresh. */
  minutesAgo: number;
  latitude: number;
  longitude: number;
  address: string;
  locality: string;
  transcript: string;
  updates: DispatchUpdate[];
};

/**
 * RFC 4180 enough for this file: comma separated, double quotes around any
 * field holding a comma, "" for a literal quote inside one. Written here
 * rather than taken as a dependency because it is twenty lines and the
 * input is a file in this repository.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }

  // A file not ending in a newline still has a last row to flush.
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

/**
 * Updates share one cell: "12:Units on scene. | 25:One in custody."
 * The minutes are relative to the call, so they survive re-seeding too.
 */
export function parseUpdates(cell: string): DispatchUpdate[] {
  if (!cell.trim()) return [];

  return cell
    .split("|")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const separator = entry.indexOf(":");
      if (separator === -1) {
        throw new Error(`Update is missing its "minutes:" prefix: ${entry}`);
      }

      const minutesAfter = Number(entry.slice(0, separator));
      if (!Number.isFinite(minutesAfter)) {
        throw new Error(`Update has a non-numeric minute offset: ${entry}`);
      }

      return { minutesAfter, message: entry.slice(separator + 1).trim() };
    });
}

const COLUMNS = [
  "externalId",
  "code",
  "minutesAgo",
  "latitude",
  "longitude",
  "address",
  "locality",
  "transcript",
  "updates",
] as const;

/** Parses the whole fixture, throwing on anything it cannot map. */
export function loadDispatchCalls(csv: string): DispatchCall[] {
  const [header, ...rows] = parseCsv(csv);

  if (!header) throw new Error("Dispatch CSV is empty.");
  for (const [index, name] of COLUMNS.entries()) {
    if (header[index]?.trim() !== name) {
      throw new Error(`Dispatch CSV column ${index} should be "${name}", found "${header[index]}".`);
    }
  }

  return rows.map((row) => {
    // A row with extra cells means a comma escaped its quotes, which would
    // otherwise truncate the last column in silence rather than fail.
    if (row.length !== COLUMNS.length) {
      throw new Error(
        `Row ${row[0]} has ${row.length} columns, expected ${COLUMNS.length}. ` +
          `A field holding a comma must be wrapped in double quotes.`
      );
    }

    const cell = (name: (typeof COLUMNS)[number]) => (row[COLUMNS.indexOf(name)] ?? "").trim();

    const code = cell("code");
    const known = DISPATCH_CODES[code];
    if (!known) throw new Error(`Unknown CAD code "${code}" on ${cell("externalId")}.`);

    const minutesAgo = Number(cell("minutesAgo"));
    const latitude = Number(cell("latitude"));
    const longitude = Number(cell("longitude"));
    if (!Number.isFinite(minutesAgo) || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      throw new Error(`Non-numeric minutesAgo or coordinates on ${cell("externalId")}.`);
    }

    return {
      externalId: cell("externalId"),
      code,
      label: known.label,
      category: known.category,
      severity: known.severity,
      minutesAgo,
      latitude,
      longitude,
      address: cell("address"),
      locality: cell("locality"),
      transcript: cell("transcript"),
      updates: parseUpdates(cell("updates")),
    };
  });
}
