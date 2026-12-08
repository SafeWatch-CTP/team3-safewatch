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
  FACILITY_PIN,
  MAP_HEIGHT_CLASS,
  MAX_FIT_ZOOM,
  SEVERITY_PIN,
  categoryLabel,
  facilityBounds,
  facilityPinName,
  googleMapsDirectionsUrl,
  incidentAnchorId,
  initialView,
  pinName,
  type MapIncident,
} from "./incident-map-model";
import type { Coordinates } from "./device-location";

// OSMF tile usage policy: light use only, attribution required. Production
// traffic needs a provider that permits it — swap this one constant.
const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const PIN_SIZE = 28; // px: Leaflet positions icons in pixels
const FIT_OPTIONS: FitBoundsOptions = { padding: [32, 32], maxZoom: MAX_FIT_ZOOM };
const FACILITY_FIT_OPTIONS: FitBoundsOptions = { padding: [32, 32], maxZoom: 15 };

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

  // Popup content stays mounted between opens, so focus follows the open
  // state rather than mounting.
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
        {incident.title}
      </h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-muted">
        <dt className="font-medium">Severity</dt>
        <dd>{SEVERITY_PIN[incident.severity].label}</dd>
        <dt className="font-medium">Category</dt>
        <dd>{categoryLabel(incident.category)}</dd>
        <dt className="font-medium">Address</dt>
        <dd>{incident.address ?? "Address unavailable"}</dd>
      </dl>
      <a href={`#${incidentAnchorId(incident.id)}`} className="font-medium text-accent-deep underline">
        Show in list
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
    <div className="space-y-2 text-sm">
      <h3
        ref={titleRef}
        tabIndex={-1}
        className="incident-popup__title text-base font-semibold text-fg"
      >
        {title}
      </h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-muted">
        <dt className="font-medium">Type</dt>
        <dd>{label}</dd>
        <dt className="font-medium">Address</dt>
        <dd>{facility.address ?? "Address unavailable"}</dd>
      </dl>
      {source === "overpass" && (
        <a
          href={googleMapsDirectionsUrl(origin, facility)}
          target="_blank"
          rel="noreferrer"
          className="font-medium text-accent-deep underline"
        >
          Get directions (opens Google Maps)
        </a>
      )}
    </div>
  );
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

export type IncidentMapProps = {
  incidents: MapIncident[];
  labelledBy: string;
  describedBy: string;
};

export function IncidentMapLeaflet({ incidents, labelledBy, describedBy }: IncidentMapProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [tilesFailed, setTilesFailed] = useState(false);
  const [facilityState, setFacilityState] = useState<FacilityState>({ status: "off" });
  const [facilityReload, setFacilityReload] = useState(0);
  const [showFacilities, setShowFacilities] = useState(false);
  const facilitiesLoaded = useRef(false);
  const [origin, setOrigin] = useState<Coordinates | null>(null);

  const view = useMemo(() => initialView(incidents), [incidents]);
  // A new icon object makes react-leaflet replace the pin's element, which
  // would drop focus from it on every popup open/close.
  const icons = useMemo(() => new Map(incidents.map((i) => [i.id, pinIcon(i)])), [incidents]);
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
      if (isCoordinates(detail)) setOrigin({ latitude: detail.latitude, longitude: detail.longitude });
    };
    window.addEventListener("safewatch:location-updated", onLocationUpdated);
    return () => window.removeEventListener("safewatch:location-updated", onLocationUpdated);
  }, []);

  const visible: FacilityState = showFacilities ? facilityState : { status: "off" };

  const viewProps =
    view.kind === "bounds"
      ? { bounds: view.bounds, boundsOptions: FIT_OPTIONS }
      : { center: view.center, zoom: view.zoom };

  return (
    <div className="space-y-2">
      <MapContainer
        {...viewProps}
        scrollWheelZoom={false}
        className={`incident-map isolate ${MAP_HEIGHT_CLASS} w-full rounded-lg border border-border`}
      >
        <MapKeyboardAndName labelledBy={labelledBy} describedBy={describedBy} />
        <FacilityViewport facilityState={visible} />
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
      </MapContainer>

      <section
        aria-labelledby="nearby-facilities-heading"
        className="space-y-3 rounded-lg border border-border bg-surface p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="nearby-facilities-heading" className="font-semibold">
            Emergency services in Manhattan
          </h3>
          <button
            type="button"
            aria-pressed={showFacilities}
            onClick={() => setShowFacilities((current) => !current)}
            className="rounded border border-border px-3 py-1.5 text-sm font-medium"
          >
            {showFacilities ? "Hide on map" : "Show on map"}
          </button>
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
              onClick={() => setFacilityReload((current) => current + 1)}
              className="rounded border border-border px-3 py-1.5 text-sm font-medium"
            >
              Try again
            </button>
          </div>
        )}
        {visible.status === "ready" && visible.facilities.length === 0 && (
          <p role="status" className="text-sm text-muted">
            No matching facilities were found in Manhattan.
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

      {/* Present from the first render so the message is announced when it appears. */}
      <p role="status" className="text-sm text-muted">
        {tilesFailed
          ? "Map tiles couldn't load. The incident and facility lists remain available."
          : ""}
      </p>
    </div>
  );
}
