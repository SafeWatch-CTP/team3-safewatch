// The map's surroundings, rendered on the server so the heading, summary,
// pin keys and skip link are there before (and without) the map's
// JavaScript. Behavior: docs/specs/incidents/incident-map.md.
import { IncidentMap } from "./incident-map";
import {
  FACILITY_ORDER,
  FACILITY_PIN,
  SEVERITY_ORDER,
  SEVERITY_PIN,
  mapSummary,
  type MapIncident,
} from "./incident-map-model";

const HEADING_ID = "incident-map-heading";
const HELP_ID = "incident-map-help";

export function IncidentMapSection({
  incidents,
  listId,
}: {
  incidents: MapIncident[];
  listId: string;
}) {
  return (
    // Not a <section>: the map container itself is the named region, and a
    // second landmark with the same name would only add noise.
    <div className="space-y-3">
      <h2 id={HEADING_ID} className="text-lg font-semibold">
        Incident and emergency services map
      </h2>
      <p id={HELP_ID} className="text-sm text-muted">
        {mapSummary(incidents.length)}
        {incidents.length > 0 && " Incident pins open their details; the list below has the same incidents."}{" "}
        Emergency services in New York City are shown on the map.{" "}
        Arrow keys pan the map, and plus and minus zoom.
      </p>

      <div className="space-y-2 text-sm">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="font-medium">Incident key:</span>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {SEVERITY_ORDER.map((severity) => {
              const { label, letter, color } = SEVERITY_PIN[severity];
              return (
                <li key={severity} className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    style={{ backgroundColor: color }}
                    className="inline-flex size-5 items-center justify-center rounded-full text-xs font-bold text-white"
                  >
                    {letter}
                  </span>
                  {label}
                </li>
              );
            })}
          </ul>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="font-medium">Facility key:</span>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {FACILITY_ORDER.map((kind) => {
              const { label, letter, color } = FACILITY_PIN[kind];
              return (
                <li key={kind} className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    style={{ backgroundColor: color }}
                    className="inline-flex size-5 items-center justify-center rounded-full text-xs font-bold text-white"
                  >
                    {letter}
                  </span>
                  {label}
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <a
        href={`#${listId}`}
        className="sr-only focus:not-sr-only focus:inline-block focus:rounded focus:bg-accent-deep focus:px-3 focus:py-1.5 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip map to incident list
      </a>

      <IncidentMap incidents={incidents} labelledBy={HEADING_ID} describedBy={HELP_ID} />
    </div>
  );
}
