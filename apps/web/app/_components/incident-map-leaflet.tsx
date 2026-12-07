"use client";

// The street map itself. Browser-only (Leaflet touches window on import), so
// it is loaded through incident-map.tsx with ssr: false — never import this
// file from a server component. Behavior: docs/specs/incidents/incident-map.md.
import "leaflet/dist/leaflet.css";
import L, { type FitBoundsOptions, type Marker as LeafletMarker, type PopupEvent } from "leaflet";
import { useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, Marker, Popup, TileLayer, useMap } from "react-leaflet";
import type { SafetyFacility, SafetyFacilitySource } from "@project/services";
import {
  FACILITY_ORDER,
  FACILITY_PIN,
  MAX_FIT_ZOOM,
  SEVERITY_ORDER,
  SEVERITY_PIN,
  categoryLabel,
  facilityBounds,
  facilityPinName,
  googleMapsDirectionsUrl,
  initialView,
  pinName,
  popupAddress,
  USER_PIN,
  userPinName,
  type MapIncident,
} from "./incident-map-model";
import { getDeviceLocation, type Coordinates } from "./device-location";

// OSMF tile usage policy: light use only, attribution required. Production
// traffic needs a provider that permits it — swap this one constant.
const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const PIN_SIZE = 28; // px: Leaflet positions icons in pixels
// The user's own pin is larger than an incident pin: it is the one mark the
// eye looks for, and its pulse needs room around the dot.
const USER_PIN_SIZE = 34;
const FIT_OPTIONS: FitBoundsOptions = { padding: [32, 32], maxZoom: MAX_FIT_ZOOM };
const FACILITY_FIT_OPTIONS: FitBoundsOptions = { padding: [32, 32], maxZoom: 15 };
const RECENTER_ZOOM = 15;
// The map's controls take the nav dock's navy and its shadow, so the chrome
// over the tiles belongs to the same surface as the nav. White glyphs, and
// outline-white because the ground is dark (docs/specs/design-system.md).
const CONTROL_BUTTON =
  "grid size-11 place-items-center text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";
const CONTROL_SURFACE = "bg-accent-deep shadow-[0_8px_28px_rgba(16,48,127,0.45)]";
const CONTROL_PANEL = `rounded-2xl ${CONTROL_SURFACE}`;
const CONTROL_FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";
type FacilityState =
  | { status: "off" }
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; source: SafetyFacilitySource; facilities: SafetyFacility[] };

// divIcon takes an HTML string, and titles come from external feeds.
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Leaflet makes the icon element itself the button (role="button",
// tabindex="0"), so the name has to be text inside it. The letter is hidden
// so the name isn't read as "C Critical severity: …".
function pinIcon(incident: MapIncident): L.DivIcon {
  const { letter, color } = SEVERITY_PIN[incident.severity];
  return L.divIcon({
    className: "incident-pin",
    html:
      `<span class="incident-pin__dot" style="background-color:${color}" aria-hidden="true">${letter}</span>` +
      `<span class="incident-pin__name">${escapeHtml(pinName(incident))}</span>`,
    iconSize: [PIN_SIZE, PIN_SIZE],
    iconAnchor: [PIN_SIZE / 2, PIN_SIZE / 2],
    popupAnchor: [0, -PIN_SIZE / 2],
  });
}

function facilityIcon(facility: SafetyFacility): L.DivIcon {
  const { letter, color } = FACILITY_PIN[facility.kind];
  return L.divIcon({
    className: "incident-pin facility-pin",
    html:
      `<span class="incident-pin__dot" style="background-color:${color}" aria-hidden="true">${letter}</span>` +
      `<span class="incident-pin__name">${escapeHtml(facilityPinName(facility))}</span>`,
    iconSize: [PIN_SIZE, PIN_SIZE],
    iconAnchor: [PIN_SIZE / 2, PIN_SIZE / 2],
    popupAnchor: [0, -PIN_SIZE / 2],
  });
}

// The user's own point. No letter, so it can't be read as a severity or
// facility pin: docs/specs/location/location-on-map.md.
function userIcon(): L.DivIcon {
  return L.divIcon({
    className: "incident-pin user-pin",
    html:
      `<span class="user-pin__dot" style="background-color:${USER_PIN.color}" aria-hidden="true"></span>` +
      `<span class="incident-pin__name">${escapeHtml(userPinName())}</span>`,
    iconSize: [USER_PIN_SIZE, USER_PIN_SIZE],
    iconAnchor: [USER_PIN_SIZE / 2, USER_PIN_SIZE / 2],
    popupAnchor: [0, -USER_PIN_SIZE / 2],
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCoordinates(value: unknown): value is Coordinates & Record<string, unknown> {
  return (
    isRecord(value) &&
    typeof value.latitude === "number" &&
    Number.isFinite(value.latitude) &&
    value.latitude >= -90 &&
    value.latitude <= 90 &&
    typeof value.longitude === "number" &&
    Number.isFinite(value.longitude) &&
    value.longitude >= -180 &&
    value.longitude <= 180
  );
}

function isSafetyFacility(value: unknown): value is SafetyFacility {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.kind === "string" &&
    Object.prototype.hasOwnProperty.call(FACILITY_PIN, value.kind) &&
    (typeof value.name === "string" || value.name === null) &&
    (typeof value.address === "string" || value.address === null) &&
    isCoordinates(value)
  );
}

function isFacilityResponse(
  value: unknown
): value is {
  source: SafetyFacilitySource;
  facilities: SafetyFacility[];
} {
  return (
    isRecord(value) &&
    (value.source === "sample" || value.source === "overpass") &&
    Array.isArray(value.facilities) &&
    value.facilities.every(isSafetyFacility)
  );
}

// Focus goes back to the pin only if it was in the popup (or was dropped to
// <body> when the popup left the DOM), so a click elsewhere isn't overridden.
function returnFocusToPin(event: PopupEvent) {
  const active = document.activeElement;
  const popupElement = event.popup.getElement();
  if (!active || active === document.body || popupElement?.contains(active)) {
    (event.target as LeafletMarker).getElement()?.focus({ preventScroll: true });
  }
}

// Names the map's focusable container and fills two keyboard gaps Leaflet
// leaves: Escape only closes a popup while the container itself has focus,
// and Space does nothing on a pin.
function MapKeyboardAndName({ labelledBy, describedBy }: { labelledBy: string; describedBy: string }) {
  const map = useMap();

  useEffect(() => {
    const container = map.getContainer();
    container.setAttribute("role", "region");
    container.setAttribute("aria-labelledby", labelledBy);
    container.setAttribute("aria-describedby", describedBy);

    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      if (event.key === "Escape") {
        map.closePopup();
      } else if (event.key === " " && target.classList.contains("incident-pin")) {
        event.preventDefault(); // Space would otherwise scroll the page
        target.click(); // same path as a pointer click, which toggles the popup
      }
    }

    container.addEventListener("keydown", onKeyDown);
    return () => container.removeEventListener("keydown", onKeyDown);
  }, [map, labelledBy, describedBy]);

  return null;
}

function PopupBody({ incident, isOpen }: { incident: MapIncident; isOpen: boolean }) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const address = popupAddress(incident.title, incident.address);

  // Popup content stays mounted between opens, so focus follows the open
  // state rather than mounting.
  useEffect(() => {
    if (isOpen) titleRef.current?.focus({ preventScroll: true });
  }, [isOpen]);

  return (
    <div className="space-y-1 text-sm">
      <h3
        ref={titleRef}
        tabIndex={-1}
        className="incident-popup__title text-[0.9375rem] font-semibold leading-snug text-accent-deep"
      >
        {incident.title}
      </h3>
      <p className="text-xs text-muted">
        {SEVERITY_PIN[incident.severity].label} severity · {categoryLabel(incident.category)}
      </p>
      {address && <p className="text-xs text-muted">{address}</p>}
      <a
        href={`/incident_feed/${incident.id}`}
        className="inline-block pt-1 text-xs font-medium text-accent underline"
      >
        Full report
      </a>
    </div>
  );
}

function FacilityPopupBody({
  facility,
  origin,
  source,
  isOpen,
}: {
  facility: SafetyFacility;
  origin: Coordinates | null;
  source: SafetyFacilitySource;
  isOpen: boolean;
}) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const label = FACILITY_PIN[facility.kind].label;
  const title = facility.name ?? label;

  useEffect(() => {
    if (isOpen) titleRef.current?.focus({ preventScroll: true });
  }, [isOpen]);

  return (
    <div className="space-y-1 text-sm">
      <h3
        ref={titleRef}
        tabIndex={-1}
        className="incident-popup__title text-[0.9375rem] font-semibold leading-snug text-accent-deep"
      >
        {title}
      </h3>
      <p className="text-xs text-muted">
        {label}
        {facility.address ? ` · ${facility.address}` : ""}
      </p>
      {source === "overpass" && (
        <a
          href={googleMapsDirectionsUrl(origin, facility)}
          target="_blank"
          rel="noreferrer"
          className="inline-block pt-1 text-xs font-medium text-accent underline"
        >
          Get directions (opens Google Maps)
        </a>
      )}
    </div>
  );
}

function UserPopupBody({
  point,
  isOpen,
}: {
  point: Coordinates;
  isOpen: boolean;
}) {
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (isOpen) titleRef.current?.focus({ preventScroll: true });
  }, [isOpen]);

  return (
    <div className="space-y-2 text-sm">
      <h3
        ref={titleRef}
        tabIndex={-1}
        className="incident-popup__title text-base font-semibold text-fg"
      >
        {USER_PIN.label}
      </h3>
      <p className="text-muted">
        {point.latitude}, {point.longitude}
      </p>
      {/* The panel owns saving a location, so this asks it to open rather
          than offering a second way to set the point. */}
      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event("safewatch:open-location-panel"))}
        className="font-medium text-accent-deep underline"
      >
        Change location
      </button>
    </div>
  );
}

// Recentres once per save. The page load case passes no target, because a
// view zoomed to the pin would hide every incident that is not nearby.
function UserViewport({ target }: { target: { point: Coordinates; nonce: number } | null }) {
  const map = useMap();

  useEffect(() => {
    if (!target) return;
    map.flyTo([target.point.latitude, target.point.longitude], RECENTER_ZOOM);
  }, [target, map]);

  return null;
}

function FacilityViewport({ facilityState }: { facilityState: FacilityState }) {
  const map = useMap();

  useEffect(() => {
    if (facilityState.status !== "ready") return;
    if (facilityState.facilities.length > 0) {
      map.fitBounds(facilityBounds(facilityState.facilities), FACILITY_FIT_OPTIONS);
    }
  }, [facilityState, map]);

  return null;
}
// Decorative: each control's name is its aria-label. /public/icons has no
// layers or locate PNG yet, so these stay inline until it does.
function LocateGlyph() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <circle cx="12" cy="12" r="7" />
      <circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none" />
      <path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3" strokeLinecap="round" />
    </svg>
  );
}

function KeyDot({ letter, color }: { letter: string; color: string }) {
  return (
    <span
      aria-hidden="true"
      style={{ backgroundColor: color }}
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
    >
      {letter}
    </span>
  );
}

// The key the control column's letters need (incident-map.md). It takes the
// chrome's navy, because it explains the chrome rather than the page, and it
// is w-fit in the bottom-left so it never covers the middle of the map.
function FacilityKey({
  source,
  onClose,
}: {
  source: SafetyFacilitySource | null;
  onClose: () => void;
}) {
  return (
    <div className="relative w-fit rounded-3xl border border-border bg-surface py-4 pl-5 pr-14 text-fg shadow-[0_10px_30px_rgba(38,59,152,0.22)]">
      <h3 className="text-base font-semibold">Facility key</h3>
      <button
        type="button"
        onClick={onClose}
        aria-label="Close the facility key"
        className="absolute right-3 top-3 grid size-9 place-items-center rounded-full text-muted transition hover:bg-tint hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="size-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
      <ul className="mt-3 space-y-2.5 text-sm">
        {FACILITY_ORDER.map((kind) => (
          <li key={kind} className="flex items-center gap-2.5">
            <KeyDot letter={FACILITY_PIN[kind].letter} color={FACILITY_PIN[kind].color} />
            {FACILITY_PIN[kind].label}
          </li>
        ))}
      </ul>
      {/* The warning can't wait for the sheet to be opened: the pins are on
          the map already. nearby-emergency-services.md calls for it to be
          prominent in sample mode. */}
      {source === "sample" && (
        <p className="mt-3 max-w-[15rem] text-xs font-semibold text-muted">
          Demo data only. These are not real facilities.
        </p>
      )}
    </div>
  );
}

// The facility layer's switch, in the bottom-left under the key it opens.
// A border rather than a ring for the pressed state: the surface already
// carries a shadow, and the design system keeps ring out of this stack.
function FacilityPill({
  showFacilities,
  onToggle,
}: {
  showFacilities: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={showFacilities}
      onClick={onToggle}
      className={`${CONTROL_SURFACE} ${CONTROL_FOCUS} flex w-fit items-center gap-2 rounded-full border-2 px-3 py-2 ${
        showFacilities ? "border-accent" : "border-transparent opacity-80"
      }`}
    >
      <span className="sr-only">Show facilities on the map</span>
      {FACILITY_ORDER.map((kind) => (
        <KeyDot key={kind} letter={FACILITY_PIN[kind].letter} color={FACILITY_PIN[kind].color} />
      ))}
    </button>
  );
}

// Replaces Leaflet's own zoom control so the buttons use the app's surfaces.
// Rendered inside <MapContainer>, so useMap() reaches the map instance and
// .leaflet-container's own `position: relative` anchors the absolute layout.
function MapControls() {
  const map = useMap();
  const ref = useRef<HTMLDivElement>(null);
  const [locateError, setLocateError] = useState<string | null>(null);

  // Without this a click on a button also reaches the map underneath, which
  // closes any open popup and double-fires the zoom buttons.
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    L.DomEvent.disableClickPropagation(element);
    L.DomEvent.disableScrollPropagation(element);
  }, []);

  async function recenterOnDevice() {
    setLocateError(null);
    try {
      const { latitude, longitude } = await getDeviceLocation();
      map.flyTo([latitude, longitude], RECENTER_ZOOM);
    } catch {
      setLocateError("Your device location isn't available right now.");
    }
  }

  return (
    <>
      <div
        ref={ref}
        className="absolute right-3 top-[38%] z-[1000] flex flex-col items-end gap-2"
      >
        <div className={`${CONTROL_PANEL} overflow-hidden`}>
          <button
            type="button"
            onClick={() => map.zoomIn()}
            aria-label="Zoom in"
            className={`${CONTROL_BUTTON} text-xl`}
          >
            <span aria-hidden="true">+</span>
          </button>
          <div aria-hidden="true" className="mx-2 h-px bg-white/25" />
          <button
            type="button"
            onClick={() => map.zoomOut()}
            aria-label="Zoom out"
            className={`${CONTROL_BUTTON} text-xl`}
          >
            <span aria-hidden="true">−</span>
          </button>
        </div>

        <button
          type="button"
          onClick={recenterOnDevice}
          aria-label="Center the map on my location"
          className={`${CONTROL_PANEL} ${CONTROL_BUTTON} text-accent-light`}
        >
          <LocateGlyph />
        </button>
      </div>

      {/* On the page from the first render, so it is announced when it appears. */}
      <p role="status" className="sr-only">
        {locateError ?? ""}
      </p>
    </>
  );
}

// The facility list, its source warning and its retry. Full-bleed opens it
// as a sheet from the key; the page layout keeps it inline. The list and the
// warning are contracts: docs/specs/location/nearby-emergency-services.md.
function FacilityPanel({
  visible,
  showFacilities,
  onToggleFacilities,
  onRetry,
  origin,
  fullBleed,
}: {
  visible: FacilityState;
  showFacilities: boolean;
  onToggleFacilities: () => void;
  onRetry: () => void;
  origin: Coordinates | null;
  fullBleed: boolean;
}) {
  return (
    <section
      aria-labelledby="nearby-facilities-heading"
      className="space-y-3 rounded-2xl border border-border bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="nearby-facilities-heading" className="font-semibold">
          Emergency services in New York City
        </h3>
        {/* Full-bleed has the P/F/E switch in the control column, so a
            second toggle here would be two controls for one layer. */}
        {!fullBleed && (
          <button
            type="button"
            aria-pressed={showFacilities}
            onClick={onToggleFacilities}
            className="rounded border border-border px-3 py-1.5 text-sm font-medium"
          >
            {showFacilities ? "Hide on map" : "Show on map"}
          </button>
        )}
      </div>
      {!showFacilities && (
        <p className="text-sm text-muted">
          Police stations, fire stations and emergency departments are hidden. Turn them on to
          see them on the map and in a list.
        </p>
      )}
      {visible.status === "ready" && visible.source === "sample" && (
          <p className="text-sm text-muted">
            <strong>
              Demo data only: these fictional NYC locations are not real facilities. Do not use
              them for navigation or emergencies.
            </strong>
          </p>
        )}
      {visible.status === "ready" && visible.source === "overpass" && (
        <p className="text-sm text-muted">
          Google Maps receives your saved location only if you choose directions. Facility data
          may be incomplete or out of date; for immediate danger, contact local emergency
          services.
        </p>
      )}
      {visible.status === "ready" && visible.source === "overpass" && (
          <p className="text-sm">
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noreferrer"
              className="text-accent-deep underline"
            >
              © OpenStreetMap contributors
            </a>
          </p>
        )}
      {visible.status === "loading" && (
        <p role="status" className="text-sm text-muted">
          Loading emergency services…
        </p>
      )}
      {visible.status === "error" && (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-muted">
            Emergency services couldn’t be loaded. The incident map and feed are still available.
          </p>
          <button
            type="button"
            onClick={onRetry}
            className="rounded border border-border px-3 py-1.5 text-sm font-medium"
          >
            Try again
          </button>
        </div>
      )}
      {visible.status === "ready" && visible.facilities.length === 0 && (
        <p role="status" className="text-sm text-muted">
          No matching facilities were found in New York City.
        </p>
      )}
      {visible.status === "ready" && visible.facilities.length > 0 && (
        <ul className="space-y-2">
          {visible.facilities.map((facility) => (
            <li key={facility.id} className="rounded border border-border p-3 text-sm">
              <p className="font-medium">
                {facility.name ?? FACILITY_PIN[facility.kind].label}
              </p>
              <p className="text-muted">
                {FACILITY_PIN[facility.kind].label}
                {facility.address ? ` · ${facility.address}` : ""}
              </p>
              {visible.source === "overpass" && (
                <a
                  href={googleMapsDirectionsUrl(origin, facility)}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-block font-medium text-accent-deep underline"
                >
                  Get directions (opens Google Maps)
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export type IncidentMapProps = {
  incidents: MapIncident[];
  labelledBy: string;
  describedBy: string;
  fullBleed?: boolean;
  /** The saved location, read on the server so the pin is on the first paint. */
  savedLocation?: Coordinates | null;
};

export function IncidentMapLeaflet({
  incidents,
  labelledBy,
  describedBy,
  fullBleed = false,
  savedLocation = null,
}: IncidentMapProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [tilesFailed, setTilesFailed] = useState(false);
  const [facilityState, setFacilityState] = useState<FacilityState>({ status: "off" });
  const [facilityReload, setFacilityReload] = useState(0);
  const [showFacilities, setShowFacilities] = useState(false);
  const facilitiesLoaded = useRef(false);
  const [keyOpen, setKeyOpen] = useState(true);
  const [origin, setOrigin] = useState<Coordinates | null>(savedLocation);
  // The pin's point, and separately the one-time recentre target: a point
  // that arrived with the page is pinned but never recentred on.
  const [userPoint, setUserPoint] = useState<Coordinates | null>(savedLocation);
  const [recenterTarget, setRecenterTarget] = useState<{
    point: Coordinates;
    nonce: number;
  } | null>(null);

  const view = useMemo(() => initialView(incidents, savedLocation), [incidents, savedLocation]);
  // A new icon object makes react-leaflet replace the pin's element, which
  // would drop focus from it on every popup open/close.
  const icons = useMemo(() => new Map(incidents.map((i) => [i.id, pinIcon(i)])), [incidents]);
  const userPinIcon = useMemo(() => userIcon(), []);
  const facilityIcons = useMemo(
    () =>
      new Map(
        (facilityState.status === "ready" ? facilityState.facilities : []).map((facility) => [
          facility.id,
          facilityIcon(facility),
        ])
      ),
    [facilityState]
  );

  useEffect(() => {
    // Facilities load the first time they are switched on, then stay in memory.
    if (!showFacilities || facilitiesLoaded.current) return;
    const controller = new AbortController();

    async function loadFacilities() {
      setFacilityState({ status: "loading" });
      try {
        const response = await fetch("/api/v1/safety-facilities/nearby", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Facility lookup failed with status ${response.status}.`);
        const body: unknown = await response.json();
        if (!isFacilityResponse(body)) throw new Error("Facility lookup returned an invalid response.");
        facilitiesLoaded.current = true;
        setFacilityState({ status: "ready", source: body.source, facilities: body.facilities });
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error("safety-facilities-load-error", error);
        setFacilityState({ status: "error" });
      }
    }

    void loadFacilities();
    return () => controller.abort();
  }, [facilityReload, showFacilities]);

  useEffect(() => {
    const onLocationUpdated = (event: Event) => {
      const detail: unknown = (event as CustomEvent).detail;
      if (!isCoordinates(detail)) return;
      const point = { latitude: detail.latitude, longitude: detail.longitude };
      setOrigin(point);
      setUserPoint(point);
      // A second save at the same point still refocuses the map, so the
      // recentre is keyed by the save rather than by the coordinates.
      setRecenterTarget((current) => ({ point, nonce: (current?.nonce ?? 0) + 1 }));
    };
    window.addEventListener("safewatch:location-updated", onLocationUpdated);
    return () => window.removeEventListener("safewatch:location-updated", onLocationUpdated);
  }, []);

  const visible: FacilityState = showFacilities ? facilityState : { status: "off" };

  function toggleFacilities() {
    setShowFacilities((current) => !current);
    setKeyOpen(true);
  }

  const viewProps =
    view.kind === "bounds"
      ? { bounds: view.bounds, boundsOptions: FIT_OPTIONS }
      : { center: view.center, zoom: view.zoom };

  // Full-bleed fills its frame and floats the facility panel over the map; in
  // page mode everything stacks as before. mb-24 keeps Leaflet's attribution
  // clear of the nav dock.
  const frameClass = fullBleed ? "relative h-full w-full" : "space-y-2";
  const mapClass = fullBleed
    ? "incident-map isolate h-full w-full [&_.leaflet-bottom]:mb-24"
    : "incident-map isolate h-80 w-full rounded-lg border border-border";
  const panelClass = fullBleed
    ? "max-h-[38dvh] space-y-2 overflow-y-auto"
    : "space-y-2";

  return (
    <div className={frameClass}>
      <MapContainer
        {...viewProps}
        scrollWheelZoom={false}
        zoomControl={!fullBleed}
        className={mapClass}
      >
        {fullBleed && <MapControls />}
        <MapKeyboardAndName labelledBy={labelledBy} describedBy={describedBy} />
        <FacilityViewport facilityState={visible} />
        <UserViewport target={recenterTarget} />
        <TileLayer
          url={TILE_URL}
          attribution={ATTRIBUTION}
          eventHandlers={{ tileerror: () => setTilesFailed(true) }}
        />
        {/* Added in feed order, so Tab visits pins in the same order as the list. */}
        {incidents.map((incident) => (
          <Marker
            key={incident.id}
            position={[incident.latitude, incident.longitude]}
            icon={icons.get(incident.id)}
            eventHandlers={{
              popupopen: () => setOpenId(incident.id),
              popupclose: (event) => {
                setOpenId((current) => (current === incident.id ? null : current));
                returnFocusToPin(event);
              },
            }}
          >
            <Popup>
              <PopupBody incident={incident} isOpen={openId === incident.id} />
            </Popup>
          </Marker>
        ))}
        {showFacilities &&
          visible.status === "ready" &&
          visible.facilities.map((facility) => {
            const popupId = `facility:${facility.id}`;
            return (
              <Marker
                key={facility.id}
                position={[facility.latitude, facility.longitude]}
                icon={facilityIcons.get(facility.id)}
                eventHandlers={{
                  popupopen: () => setOpenId(popupId),
                  popupclose: (event) => {
                    setOpenId((current) => (current === popupId ? null : current));
                    returnFocusToPin(event);
                  },
                }}
              >
                <Popup>
                  <FacilityPopupBody
                    facility={facility}
                    origin={origin}
                    source={visible.source}
                    isOpen={openId === popupId}
                  />
                </Popup>
              </Marker>
            );
          })}
        {userPoint && (
          <Marker
            position={[userPoint.latitude, userPoint.longitude]}
            icon={userPinIcon}
            zIndexOffset={10000}
            eventHandlers={{
              popupopen: () => setOpenId("user-location"),
              popupclose: (event) => {
                setOpenId((current) => (current === "user-location" ? null : current));
                returnFocusToPin(event);
              },
            }}
          >
            <Popup>
              <UserPopupBody point={userPoint} isOpen={openId === "user-location"} />
            </Popup>
          </Marker>
        )}
      </MapContainer>



      <div
        className={
          fullBleed ? "absolute inset-x-3 bottom-28 z-10 space-y-2" : "contents"
        }
      >
        {fullBleed && showFacilities && keyOpen && (
          <FacilityKey
            source={visible.status === "ready" ? visible.source : null}
            onClose={() => setKeyOpen(false)}
          />
        )}
        {fullBleed && <FacilityPill showFacilities={showFacilities} onToggle={toggleFacilities} />}
        <div className={panelClass}>
      {!fullBleed && (
        <FacilityPanel
          visible={visible}
          showFacilities={showFacilities}
          onToggleFacilities={() => setShowFacilities((current) => !current)}
          onRetry={() => setFacilityReload((current) => current + 1)}
          origin={origin}
          fullBleed={fullBleed}
        />
      )}

      {/* Present from the first render so the message is announced when it appears. */}
      <p role="status" className="text-sm text-muted">
        {tilesFailed
          ? "Map tiles couldn't load. The incident and facility lists remain available."
          : ""}
      </p>
        </div>
      </div>
    </div>
  );
}
