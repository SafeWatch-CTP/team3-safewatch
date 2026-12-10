"use client";

// Holds the pinned incidents and keeps them current while the map is open:
// docs/specs/incidents/incident-map.md, "Refresh". The screen-reader summary
// lives here too, so its count follows the pins; it is not a live region,
// so a refresh announces nothing.
import { useEffect, useState } from "react";
import type { Coordinates } from "./device-location";
import { IncidentMapFullscreen } from "./incident-map-fullscreen";
import { mapSummary, mergeIncidents, type MapIncident } from "./incident-map-model";
import { browserPollerEnv, startIncidentPoller } from "./incident-poller";

export function LiveIncidents({
  initialIncidents,
  labelledBy,
  helpId,
  savedLocation,
}: {
  initialIncidents: MapIncident[];
  labelledBy: string;
  helpId: string;
  savedLocation: Coordinates | null;
}) {
  const [incidents, setIncidents] = useState(initialIncidents);

  useEffect(
    () => startIncidentPoller((next) => setIncidents((current) => mergeIncidents(current, next)), browserPollerEnv()),
    []
  );

  return (
    <>
      <p id={helpId} className="sr-only">
        {mapSummary(incidents.length)} Arrow keys pan the map, and plus and
        minus zoom.
      </p>

      <a
        href="/incident_feed"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[1100] focus:rounded-lg focus:bg-accent-deep focus:px-3 focus:py-1.5 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip map to the incident list
      </a>

      <IncidentMapFullscreen
        incidents={incidents}
        labelledBy={labelledBy}
        describedBy={helpId}
        savedLocation={savedLocation}
      />
    </>
  );
}
