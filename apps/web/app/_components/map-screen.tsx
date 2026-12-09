// The full-bleed frame. The map is `fixed` rather than a child of the page
// column because the app shell's padding lives on <body>; fixed positioning
// escapes it without a child hardcoding the shell's own padding values.
// Under md, left-1/2 + max-w-phone keeps the map inside the phone column; from
// md it fills the viewport right of the nav rail (12px inset + 96px rail +
// 12px gap): docs/specs/design-system.md, "The page shell".
import { FacilitiesCoachmark } from "./facilities-coachmark";
import { IncidentMapFullscreen } from "./incident-map-fullscreen";
import { mapSummary, type MapIncident } from "./incident-map-model";
import type { Coordinates } from "./device-location";
import { LocationPicker } from "./location-picker";
import { LogoutButton } from "./logout-button";
import { ReportFab } from "./report-fab";

// The frame itself, shared by the screen and its loading skeleton.
const FRAME =
  "fixed inset-y-0 left-1/2 z-0 w-full max-w-phone -translate-x-1/2 overflow-hidden md:left-30 md:right-0 md:w-auto md:max-w-none md:translate-x-0";

const HEADING_ID = "incident-map-heading";
const HELP_ID = "incident-map-help";

export function MapScreen({
  incidents,
  userId,
  savedLocation,
}: {
  incidents: MapIncident[];
  userId: string;
  savedLocation: Coordinates | null;
}) {
  return (
    <div className={FRAME}>
      <h1 id={HEADING_ID} className="sr-only">
        Active incidents map
      </h1>
      <p id={HELP_ID} className="sr-only">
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
        labelledBy={HEADING_ID}
        describedBy={HELP_ID}
        savedLocation={savedLocation}
      />

      {/* Sign-out and the existing location panel float over the map. The
          panel is the same LocationPicker the home page always used
          (docs/specs/location/user-location.md); only its position changes.
          pointer-events-none on the layer keeps the map draggable between
          them. */}
      <div className="pointer-events-none absolute inset-x-3 top-3 z-[1000] flex items-start gap-2">
        <div className="pointer-events-auto min-w-0 flex-1">
          <LocationPicker userId={userId} />
        </div>
        <div className="pointer-events-auto shrink-0">
          <LogoutButton />
        </div>
      </div>

      {/* Sits above the bottom navigation, clear of the SOS dial in its
          centre, with a gap above it so the label clears the bar. */}
      <div className="absolute bottom-28 right-1.5 z-[1000]">
        <ReportFab />
      </div>

      {/* Opens itself once a session, over everything else on the screen. */}
      <FacilitiesCoachmark />
    </div>
  );
}

// Same frame as the map, so nothing shifts when the incidents arrive.
export function MapScreenSkeleton() {
  return (
    <div className={FRAME}>
      <div className="flex h-full w-full items-center justify-center bg-panel text-sm text-muted">
        <p role="status">Loading incidents…</p>
      </div>
    </div>
  );
}
