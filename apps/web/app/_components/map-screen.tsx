// The full-bleed frame. The map is `fixed` rather than a child of the page
// column because the app shell's padding lives on <body>; fixed positioning
// escapes it without a child hardcoding the shell's own padding values.
// Under md, left-1/2 + max-w-phone keeps the map inside the phone column; from
// md it fills the viewport right of the nav rail (12px inset + 96px rail +
// 12px gap): docs/specs/design-system.md, "The page shell".
import { FacilitiesCoachmark } from "./facilities-coachmark";
import type { MapIncident } from "./incident-map-model";
import { LiveIncidents } from "./live-incidents";
import type { Coordinates } from "./device-location";
import { LocationPicker } from "./location-picker";
import { ReportFab } from "./report-fab";

// The frame itself, shared by the screen and its loading skeleton.
const FRAME =
  "fixed inset-y-0 left-1/2 z-0 w-full max-w-phone -translate-x-1/2 overflow-hidden md:left-40 md:right-0 md:w-auto md:max-w-none md:translate-x-0";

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
      {/* The summary, skip link and map, kept current while the map is open. */}
      <LiveIncidents
        initialIncidents={incidents}
        labelledBy={HEADING_ID}
        helpId={HELP_ID}
        savedLocation={savedLocation}
      />

      {/* The location panel floats over the map. It is the same
          LocationPicker the home page always used
          (docs/specs/location/user-location.md); only its position changes.
          pointer-events-none on the layer keeps the map draggable around it.
          Sign-out lives on the contacts page. */}
      {/* data-map-overlay: a focused pin or an open popup is panned clear of
          it (incident-map.md, "Kept clear of the overlays"). */}
      <div data-map-overlay className="pointer-events-none absolute inset-x-3 top-3 z-[1000] flex items-start gap-2">
        <div className="pointer-events-auto min-w-0 flex-1">
          <LocationPicker userId={userId} />
        </div>
      </div>

      {/* Under md it sits above the bottom navigation, clear of the SOS dial
          in its center, with a gap above it so the label clears the bar. From
          md the nav is a rail on the left, so it drops to the bottom-right
          corner, high enough to clear Leaflet's attribution. */}
      <div data-map-overlay="bottom" className="absolute bottom-28 right-1.5 z-[1000] md:bottom-6">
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
