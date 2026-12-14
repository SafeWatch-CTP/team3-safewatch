"use client";

// The street map itself. Browser-only (Leaflet touches window on import), so
// it is loaded through incident-map.tsx with ssr: false — never import this
// file from a server component. Behavior: docs/specs/incidents/incident-map.md.
import "leaflet/dist/leaflet.css";
import L, { type FitBoundsOptions, type Marker as LeafletMarker, type PopupEvent } from "leaflet";
import { type Ref, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, MapPin, Navigation } from "lucide-react";
import { MapContainer, Marker, Popup, TileLayer, useMap } from "react-leaflet";
import type { SafetyFacility, SafetyFacilitySource } from "@project/services";
import {
  type Edge,
  FACILITY_ORDER,
  FACILITY_PIN,
  facilityGlyphSvg,
  filterFacilities,
  overlayInsets,
  panToClear,
  type Box,
  MAX_FIT_ZOOM,
  SEVERITY_PIN,
  categoryGlyphSvg,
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
  facilityAnnouncement,
} from "./incident-map-model";
import { CategoryGlyph, FacilityGlyph } from "./category-glyph";
import { CommunityReportLabel } from "./community-report-label";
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
// an outline-white ring drawn inside the control, on the navy: outside it the
// ring would sit on light map tiles at about 1.15:1 and not be seen
// (docs/specs/design-system.md).
const INSET_FOCUS =
  "focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white";
const CONTROL_BUTTON = `grid size-11 place-items-center text-white ${INSET_FOCUS}`;
// The zoom pair sits flush in a rounded panel that clips, so its ring is
// inside each button for that reason too.
const ZOOM_BUTTON =
  "grid size-11 place-items-center rounded-2xl text-xl text-white focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white";
const CONTROL_SURFACE = "bg-accent-deep shadow-[0_8px_28px_rgba(16,48,127,0.45)]";
const CONTROL_PANEL = `rounded-2xl ${CONTROL_SURFACE}`;
const CONTROL_FOCUS = INSET_FOCUS;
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
// The pin's glyph shows what kind of incident it is; its color still shows
// severity. The glyph table lives in incident-map-model.ts, so the pins, the
// popups and the detail page cannot disagree about a category's artwork.
// Built once per category: the markup is identical for every pin of a kind.
const glyphSvgCache = new Map<string, string>();

function categoryIconSvg(category: MapIncident["category"]): string {
  let svg = glyphSvgCache.get(category);
  if (!svg) {
    svg = categoryGlyphSvg(category);
    glyphSvgCache.set(category, svg);
  }
  return svg;
}

// The severity letter, back as a corner badge. The pin's icon now says what
// kind of incident it is, so severity needs its own mark rather than colour
// alone. Use the model's explicit letter so the badge matches the map key.
function severityLetter(severity: MapIncident["severity"]): string {
  return SEVERITY_PIN[severity].letter;
}

function pinIcon(incident: MapIncident): L.DivIcon {
  const { color } = SEVERITY_PIN[incident.severity];
  const svg = categoryIconSvg(incident.category);
  return L.divIcon({
    className: "incident-pin",
    // .incident-pin__dot already centres its child (flex), so the icon needs
    // no inline layout here — only its colour.
    html:
      `<span class="incident-pin__dot" style="background-color:${color}" aria-hidden="true">${svg}</span>` +
      `<span class="incident-pin__badge" aria-hidden="true">${escapeHtml(severityLetter(incident.severity))}</span>` +
      `<span class="incident-pin__name">${escapeHtml(pinName(incident))}</span>`,
    iconSize: [PIN_SIZE, PIN_SIZE],
    iconAnchor: [PIN_SIZE / 2, PIN_SIZE / 2],
    popupAnchor: [0, -PIN_SIZE / 2],
  });
}

function facilityIcon(facility: SafetyFacility): L.DivIcon {
  const { color } = FACILITY_PIN[facility.kind];
  return L.divIcon({
    className: "incident-pin facility-pin",
    html:
      `<span class="incident-pin__dot" style="background-color:${color}" aria-hidden="true">${facilityGlyphSvg(facility.kind)}</span>` +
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

// A pin that takes focus, and a popup once it has drawn, are panned clear of
// the location bar and the nav dock (anything marked data-map-overlay).
// Leaflet's own panning only keeps them inside the map's edge, and both
// overlays sit over that edge, so its autoPanOnFocus and autoPan are off on
// every marker and popup. incident-map.md, "Kept clear of the overlays".
function boxOf(element: Element): Box {
  const { top, right, bottom, left } = element.getBoundingClientRect();
  return { top, right, bottom, left };
}

const EDGES = new Set(["top", "right", "bottom", "left"]);

function KeepClearOfOverlays() {
  const map = useMap();

  useEffect(() => {
    const container = map.getContainer();

    // panBy does not cancel a flyTo, whose later frames would carry the pin
    // straight back under an overlay; so a request made mid-flight waits for
    // the move to end. The latest request wins.
    let moving = false;
    let pending: (() => void) | null = null;
    const onMoveStart = () => {
      moving = true;
    };
    const onMoveEnd = () => {
      moving = false;
      const run = pending;
      pending = null;
      run?.();
    };
    function whenStill(run: () => void) {
      if (moving) pending = run;
      else run();
    }

    function clear(target: Element) {
      const frame = boxOf(container);
      // data-map-overlay="bottom" (or top, left, right) names the edge an
      // overlay covers; an empty value leaves it to the overlay's shape.
      const overlays = Array.from(document.querySelectorAll<HTMLElement>("[data-map-overlay]"), (element) => {
        const edge = element.dataset.mapOverlay;
        return { ...boxOf(element), edge: EDGES.has(edge ?? "") ? (edge as Edge) : undefined };
      });
      const { dx, dy } = panToClear(boxOf(target), frame, overlayInsets(frame, overlays));
      if (dx === 0 && dy === 0) return;
      map.panBy([dx, dy], { animate: !reducedMotion() });
    }

    function onFocusIn(event: FocusEvent) {
      const target = event.target as HTMLElement;
      if (!target.classList.contains("incident-pin")) return;
      whenStill(() => {
        if (document.activeElement === target) clear(target);
      });
    }

    // Two frames: react-leaflet portals the popup's body in after it opens,
    // so its height is only final once that has rendered.
    function onPopupOpen(event: PopupEvent) {
      requestAnimationFrame(() =>
        requestAnimationFrame(() =>
          whenStill(() => {
            const element = event.popup.getElement();
            if (element && event.popup.isOpen()) clear(element);
          })
        )
      );
    }

    container.addEventListener("focusin", onFocusIn);
    map.on("popupopen", onPopupOpen);
    map.on("movestart", onMoveStart);
    map.on("moveend", onMoveEnd);
    return () => {
      container.removeEventListener("focusin", onFocusIn);
      map.off("popupopen", onPopupOpen);
      map.off("movestart", onMoveStart);
      map.off("moveend", onMoveEnd);
    };
  }, [map]);

  return null;
}

// When a refresh removes the incident whose popup is open, its marker (and
// the popup with it) leaves the map, and there is no pin to return focus to.
// Focus goes to the map itself, but only if it was in the popup or was
// dropped to <body>; focus the user put elsewhere stays there.
function OpenIncidentGone({
  openId,
  incidents,
  onGone,
}: {
  openId: string | null;
  incidents: MapIncident[];
  onGone: () => void;
}) {
  const map = useMap();
  const container = map.getContainer();
  // Captured during render, before the removed popup leaves the DOM.
  const active = typeof document === "undefined" ? null : document.activeElement;
  const focusWasInPopup = Boolean(active && container.querySelector(".leaflet-popup")?.contains(active));
  const gone =
    openId !== null &&
    !openId.startsWith("facility:") &&
    openId !== "user-location" &&
    !incidents.some((incident) => incident.id === openId);

  useEffect(() => {
    if (!gone) return;
    map.closePopup();
    onGone();
    const now = document.activeElement;
    if (focusWasInPopup || !now || now === document.body) container.focus({ preventScroll: true });
  }, [gone, map, container, focusWasInPopup, onGone]);

  return null;
}

// "INVESTIGATING" -> "Investigating", the same shape categoryLabel gives a
// category. Every caller is typed, so there is no missing-status case.
function statusLabel(status: MapIncident["status"]): string {
  const words = status.toLowerCase().replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// Server components preserve Date objects, but a JSON/API caller sends text.
// Accept both so opening a popup never throws on a serialized date.
function incidentDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

// Relative for recent reports, then a short date for older ones. Supplying
// `now` keeps this helper deterministic in tests; the popup uses the clock.
function reportedTime(createdAt: Date, now = new Date()): string {
  const elapsedMinutes = Math.max(0, Math.floor((now.getTime() - createdAt.getTime()) / 60_000));
  if (elapsedMinutes < 1) return "just now";
  if (elapsedMinutes < 60) return `${elapsedMinutes} min ago`;
  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) return `${elapsedHours} hr${elapsedHours === 1 ? "" : "s"} ago`;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(createdAt);
}

function PopupBody({ incident, isOpen }: { incident: MapIncident; isOpen: boolean }) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const address = popupAddress(incident.title, incident.address);
  const reportedAt = incidentDate(incident.createdAt);

  useEffect(() => {
    if (isOpen) titleRef.current?.focus({ preventScroll: true });
  }, [isOpen]);

  return (
    <div className="map-blurb">
      <div className="map-blurb__header">
        <span className="map-blurb__icon" aria-hidden="true">
          <CategoryGlyph category={incident.category} size={20} />
        </span>
        <div className="map-blurb__heading">
          <p className="map-blurb__eyebrow">
            {categoryLabel(incident.category)}
            {incident.sourceLabel && (
              <span className="ml-1.5 rounded-full bg-tint px-2 py-0.5 text-[10px] text-accent-deep">
                {incident.sourceLabel}
              </span>
            )}
            {incident.isCommunityReport && <CommunityReportLabel className="ml-1.5 text-[10px]" />}
          </p>
          <h2 ref={titleRef} tabIndex={-1} className="incident-popup__title map-blurb__title">
            {incident.title}
          </h2>
          <p className="map-blurb__subtitle">
            {statusLabel(incident.status)}
            {reportedAt && (
              <>
                {" · "}<time dateTime={reportedAt.toISOString()}>Reported {reportedTime(reportedAt)}</time>
              </>
            )}
          </p>
        </div>
      </div>
      {address && (
        <div className="map-blurb__address">
          <MapPin size={14} aria-hidden="true" />
          <p>{address}</p>
        </div>
      )}
      <div className="map-blurb__footer">
        <span className="map-blurb__severity">{SEVERITY_PIN[incident.severity].label} severity</span>
        <a href={`/incident_feed/${incident.id}`} className="map-blurb__link">
          Full report <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      </div>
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
  const { label } = FACILITY_PIN[facility.kind];
  const title = facility.name ?? label;

  useEffect(() => {
    if (isOpen) titleRef.current?.focus({ preventScroll: true });
  }, [isOpen]);

  return (
    <div className="map-blurb">
      <div className="map-blurb__header">
        <span className="map-blurb__icon map-blurb__facility" aria-hidden="true">
          <FacilityGlyph kind={facility.kind} size={20} />
        </span>
        <div className="map-blurb__heading">
          <h2 ref={titleRef} tabIndex={-1} className="incident-popup__title map-blurb__title">{title}</h2>
          <p className="map-blurb__subtitle">{label}</p>
        </div>
      </div>
      <div className="map-blurb__address">
        <MapPin size={14} aria-hidden="true" />
        <p>{facility.address || "Address unavailable"}</p>
      </div>
      {source === "overpass" && (
        <div className="map-blurb__footer map-blurb__footer--end">
          <a
            href={googleMapsDirectionsUrl(origin, facility)}
            target="_blank"
            rel="noreferrer"
            aria-label="Get directions (opens Google Maps in a new tab)"
            className="map-blurb__link"
          >
            <Navigation size={14} aria-hidden="true" /> Directions
          </a>
        </div>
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
      <h2
        ref={titleRef}
        tabIndex={-1}
        className="incident-popup__title text-base font-semibold text-fg"
      >
        {USER_PIN.label}
      </h2>
      <p className="text-muted">
        {point.latitude}, {point.longitude}
      </p>
      {/* The panel owns saving a location, so this asks it to open rather
          than offering a second way to set the point. */}
      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event("safewatch:open-location-panel"))}
        className="inline-flex min-h-11 items-center font-medium text-accent-deep underline"
      >
        Change location
      </button>
    </div>
  );
}

// Leaflet animates zooms, flights and fits by default; a user who asked the
// system for less motion gets each move as a jump. Read at the moment of the
// move, so changing the setting needs no reload.
function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function flyOrJump(map: L.Map, point: [number, number], zoom: number) {
  if (reducedMotion()) map.setView(point, zoom, { animate: false });
  else map.flyTo(point, zoom);
}

// Recentres once per save. The page load case passes no target, because a
// view zoomed to the pin would hide every incident that is not nearby.
function UserViewport({ target }: { target: { point: Coordinates; nonce: number } | null }) {
  const map = useMap();

  useEffect(() => {
    if (!target) return;
    flyOrJump(map, [target.point.latitude, target.point.longitude], RECENTER_ZOOM);
  }, [target, map]);

  return null;
}

function FacilityViewport({ facilityState }: { facilityState: FacilityState }) {
  const map = useMap();

  useEffect(() => {
    if (facilityState.status !== "ready") return;
    if (facilityState.facilities.length > 0) {
      map.fitBounds(facilityBounds(facilityState.facilities), {
        ...FACILITY_FIT_OPTIONS,
        animate: !reducedMotion(),
      });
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

function KeyDot({ kind, muted = false }: { kind: SafetyFacility["kind"]; muted?: boolean }) {
  return (
    <span
      aria-hidden="true"
      style={{ backgroundColor: FACILITY_PIN[kind].color }}
      className={`inline-flex size-7 shrink-0 items-center justify-center rounded-full text-white transition-opacity ${muted ? "opacity-35" : ""}`}
    >
      <FacilityGlyph kind={kind} size={16} />
    </span>
  );
}

// The key the control column's symbols need (incident-map.md). It takes the
// chrome's navy, because it explains the chrome rather than the page, and it
// is w-fit in the bottom-left so it never covers the middle of the map.
function FacilityKey({
  source,
  hidden,
  onToggleKind,
  onClose,
}: {
  source: SafetyFacilitySource | null;
  hidden: ReadonlySet<SafetyFacility["kind"]>;
  onToggleKind: (kind: SafetyFacility["kind"]) => void;
  onClose: () => void;
}) {
  return (
    <div className="relative w-fit rounded-3xl border border-border bg-surface py-4 pl-5 pr-14 text-fg shadow-[0_10px_30px_rgba(38,59,152,0.22)]">
      <h2 className="text-base font-semibold">Facility key</h2>
      <button
        type="button"
        onClick={onClose}
        aria-label="Close the facility key"
        className="absolute right-2 top-2 grid size-11 place-items-center rounded-full text-muted transition hover:bg-tint hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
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
      {/* Each row is the filter for its type: pressed means its pins are on
          the map. nearby-emergency-services.md, "Filtering by type". */}
      <ul className="-mx-2 mt-2 text-sm" role="group" aria-label="Facility types shown on the map">
        {FACILITY_ORDER.map((kind) => {
          const shown = !hidden.has(kind);
          return (
            <li key={kind}>
              <button
                type="button"
                aria-pressed={shown}
                onClick={() => onToggleKind(kind)}
                className={`flex min-h-11 w-full items-center gap-2.5 rounded-2xl px-2 text-left transition-colors hover:bg-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  shown ? "text-fg" : "text-muted line-through"
                }`}
              >
                <KeyDot kind={kind} muted={!shown} />
                {FACILITY_PIN[kind].label}
              </button>
            </li>
          );
        })}
      </ul>
      {/* The warning can't wait for the sheet to be opened: the pins are on
          the map already. nearby-emergency-services.md calls for it to be
          prominent in sample mode. */}
      {source === "sample" && (
        <p className="mt-3 max-w-[15rem] text-xs font-semibold text-muted">
          Demo data.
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
  hidden,
  onToggle,
  ref,
}: {
  showFacilities: boolean;
  hidden: ReadonlySet<SafetyFacility["kind"]>;
  onToggle: () => void;
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      ref={ref}
      type="button"
      aria-pressed={showFacilities}
      onClick={onToggle}
      className={`${CONTROL_SURFACE} ${CONTROL_FOCUS} flex w-fit items-center gap-2 rounded-full border-2 px-3 py-2 ${
        showFacilities ? "border-accent" : "border-transparent opacity-80"
      }`}
    >
      <span className="sr-only">Show facilities on the map</span>
      {FACILITY_ORDER.map((kind) => (
        <KeyDot key={kind} kind={kind} muted={hidden.has(kind)} />
      ))}
    </button>
  );
}

// Replaces Leaflet's own zoom control so the buttons use the app's surfaces.
// Rendered inside <MapContainer>, so useMap() reaches the map instance and
// .leaflet-container's own `position: relative` anchors the absolute layout.
// onLocated receives the device point, so the user's pin can follow it.
function MapControls({ onLocated }: { onLocated: (point: Coordinates) => void }) {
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
      onLocated({ latitude, longitude });
      flyOrJump(map, [latitude, longitude], RECENTER_ZOOM);
    } catch {
      setLocateError("Your device location isn't available right now.");
    }
  }

  return (
    <>
      <div
        ref={ref}
        data-map-overlay="right"
        className="absolute right-3 top-[38%] z-[1000] flex flex-col items-end gap-2"
      >
        <div className={`${CONTROL_PANEL} overflow-hidden`}>
          <button
            type="button"
            onClick={() => map.zoomIn(1, { animate: !reducedMotion() })}
            aria-label="Zoom in"
            className={ZOOM_BUTTON}
          >
            <span aria-hidden="true">+</span>
          </button>
          <div aria-hidden="true" className="mx-2 h-px bg-white/25" />
          <button
            type="button"
            onClick={() => map.zoomOut(1, { animate: !reducedMotion() })}
            aria-label="Zoom out"
            className={ZOOM_BUTTON}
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
// What the facility layer still has to say when it has no list to say it in:
// its loading, empty and error states, and the OpenStreetMap attribution and
// guidance that live mode owes (nearby-emergency-services.md). The sample
// warning is on the key itself, beside the pins it describes.
// Its states are spoken by the map's one live region (facilityAnnouncement),
// so the card's paragraphs carry no role. Try again disappears as it is
// pressed; focus moves to the card so it is not dropped on the page.
function FacilityStatus({
  visible,
  allHidden,
  onRetry,
}: {
  visible: FacilityState;
  allHidden: boolean;
  onRetry: () => void;
}) {
  const card = useRef<HTMLDivElement>(null);
  if (visible.status === "off") return null;

  return (
    <div
      ref={card}
      tabIndex={-1}
      className="w-fit max-w-[18rem] rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent  border border-border bg-surface px-4 py-3 text-xs text-muted shadow-[0_10px_30px_rgba(38,59,152,0.22)]">
      <h2 className="sr-only">Emergency services in New York City</h2>

      {visible.status === "loading" && <p>Loading emergency services…</p>}

      {visible.status === "error" && (
        <div className="space-y-2">
          <p>
            Emergency services couldn’t be loaded. The incident map is still available.
          </p>
          <button
            type="button"
            onClick={() => {
              card.current?.focus();
              onRetry();
            }}
            className="min-h-11 rounded-full border border-border px-4 font-medium text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Try again
          </button>
        </div>
      )}

      {visible.status === "ready" && visible.facilities.length === 0 && (
        <p>No matching facilities were found in New York City.</p>
      )}

      {allHidden && <p>Every facility type is switched off in the key.</p>}

      {visible.status === "ready" && visible.source === "overpass" && (
        <div className="space-y-1">
          <p>
            Google Maps receives your saved location only if you choose directions. Facility
            data may be incomplete or out of date; for immediate danger, contact local
            emergency services.
          </p>
          <p>
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noreferrer"
              className="text-accent underline"
            >
              © OpenStreetMap contributors
            </a>
          </p>
        </div>
      )}
    </div>
  );
}

export type IncidentMapProps = {
  incidents: MapIncident[];
  labelledBy: string;
  describedBy: string;
  /** The saved location, read on the server so the pin is on the first paint. */
  savedLocation?: Coordinates | null;
};

export function IncidentMapLeaflet({
  incidents,
  labelledBy,
  describedBy,
  savedLocation = null,
}: IncidentMapProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [tilesFailed, setTilesFailed] = useState(false);
  const [facilityState, setFacilityState] = useState<FacilityState>({ status: "off" });
  const [facilityReload, setFacilityReload] = useState(0);
  const [showFacilities, setShowFacilities] = useState(false);
  // Types switched off in the key. Kept for the page visit, like the lookup.
  const [hiddenKinds, setHiddenKinds] = useState<ReadonlySet<SafetyFacility["kind"]>>(() => new Set());
  const facilitiesLoaded = useRef(false);
  const [keyOpen, setKeyOpen] = useState(true);
  const facilityPill = useRef<HTMLButtonElement>(null);
  const [origin, setOrigin] = useState<Coordinates | null>(savedLocation);
  // The pin's point, and separately the one-time recentre target: a point
  // that arrived with the page is pinned but never recentred on.
  const [userPoint, setUserPoint] = useState<Coordinates | null>(savedLocation);
  const [recenterTarget, setRecenterTarget] = useState<{
    point: Coordinates;
    nonce: number;
  } | null>(null);

  // MapContainer reads its view only when it mounts; computing it once says
  // so. A refresh never refits the map.
  const [view] = useState(() => initialView(incidents, savedLocation));
  // Leaflet reads its animation options once, at mount: these cover the
  // gestures (double-tap, pinch) that no call site below can pass animate to.
  const [calm] = useState(reducedMotion);
  // A new icon object makes react-leaflet replace the pin's element, which
  // would drop focus from it. Icons are cached per incident object, and a
  // refresh (mergeIncidents) keeps the object of every unchanged incident,
  // so only the pins that changed are rebuilt.
  const icons = useRef(new WeakMap<MapIncident, L.DivIcon>());
  const iconFor = (incident: MapIncident) => {
    let icon = icons.current.get(incident);
    if (!icon) {
      icon = pinIcon(incident);
      icons.current.set(incident, icon);
    }
    return icon;
  };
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
  const shownFacilities =
    visible.status === "ready" ? filterFacilities(visible.facilities, hiddenKinds) : [];
  const allHidden =
    visible.status === "ready" && visible.facilities.length > 0 && shownFacilities.length === 0;

  function toggleKind(kind: SafetyFacility["kind"]) {
    setHiddenKinds((current) => {
      const next = new Set(current);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  }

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
  // clear of the nav dock; from md the nav is a rail on the left instead.
  return (
    <div className="relative h-full w-full">
      <MapContainer
        {...viewProps}
        scrollWheelZoom={false}
        zoomControl={false}
        zoomAnimation={!calm}
        markerZoomAnimation={!calm}
        fadeAnimation={!calm}
        className="incident-map isolate h-full w-full [&_.leaflet-bottom]:mb-24 md:[&_.leaflet-bottom]:mb-0"
      >
        {/* The pin moves for this visit only; nothing is saved, so a reload
            puts it back on the saved location (location-on-map.md). */}
        <MapControls onLocated={setUserPoint} />
        <MapKeyboardAndName labelledBy={labelledBy} describedBy={describedBy} />
        <KeepClearOfOverlays />
        <OpenIncidentGone
          openId={openId}
          incidents={incidents}
          onGone={() => setOpenId(null)}
        />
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
            icon={iconFor(incident)}
            autoPanOnFocus={false}
            eventHandlers={{
              popupopen: () => setOpenId(incident.id),
              popupclose: (event) => {
                setOpenId((current) => (current === incident.id ? null : current));
                returnFocusToPin(event);
              },
            }}
          >
            <Popup className="map-blurb-popup" minWidth={240} maxWidth={280} autoPan={false}>
              <PopupBody incident={incident} isOpen={openId === incident.id} />
            </Popup>
          </Marker>
        ))}
        {showFacilities &&
          visible.status === "ready" &&
          shownFacilities.map((facility) => {
            const popupId = `facility:${facility.id}`;
            return (
              <Marker
                key={facility.id}
                position={[facility.latitude, facility.longitude]}
                icon={facilityIcons.get(facility.id)}
                autoPanOnFocus={false}
                eventHandlers={{
                  popupopen: () => setOpenId(popupId),
                  popupclose: (event) => {
                    setOpenId((current) => (current === popupId ? null : current));
                    returnFocusToPin(event);
                  },
                }}
              >
                <Popup className="map-blurb-popup" minWidth={240} maxWidth={280} autoPan={false}>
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
            autoPanOnFocus={false}
            zIndexOffset={10000}
            eventHandlers={{
              popupopen: () => setOpenId("user-location"),
              popupclose: (event) => {
                setOpenId((current) => (current === "user-location" ? null : current));
                returnFocusToPin(event);
              },
            }}
          >
            <Popup autoPan={false}>
              <UserPopupBody point={userPoint} isOpen={openId === "user-location"} />
            </Popup>
          </Marker>
        )}
      </MapContainer>



      {/* The bottom-left stack: what the layer has to say, its key, and the
          switch that turns it on, clear of the nav dock. The stack spans the
          map's width but its children are w-fit, so only they take pointer
          events; the map stays draggable and its pins clickable beside them. */}
      {/* data-map-overlay="bottom": a focused pin or popup is kept above the
          stack (incident-map.md, "Kept clear of the overlays"). */}
      <div
        data-map-overlay="bottom"
        className="pointer-events-none absolute inset-x-3 bottom-28 z-10 space-y-2 md:bottom-3 [&>*]:pointer-events-auto"
      >
        <FacilityStatus
          visible={visible}
          allHidden={allHidden}
          onRetry={() => setFacilityReload((current) => current + 1)}
        />
        {showFacilities && keyOpen && (
          <FacilityKey
            source={visible.status === "ready" ? visible.source : null}
            hidden={hiddenKinds}
            onToggleKind={toggleKind}
            onClose={() => {
              // The close button goes with the key; the pill reopens it.
              setKeyOpen(false);
              facilityPill.current?.focus();
            }}
          />
        )}
        <FacilityPill
          ref={facilityPill}
          showFacilities={showFacilities}
          hidden={hiddenKinds}
          onToggle={toggleFacilities}
        />
        <p role="status" className="sr-only">
          {facilityAnnouncement(
            visible.status,
            visible.status === "ready" ? visible.facilities.length : 0,
            shownFacilities.length,
          )}
        </p>

        {/* Present from the first render so the message is announced when it appears. */}
        <p
          role="status"
          className="w-fit text-xs text-fg/80 [text-shadow:0_1px_2px_rgb(255_255_255_/_0.9)]"
        >
          {tilesFailed
            ? "Map tiles couldn't load. The incident list in the Feed tab is still available."
            : ""}
        </p>
      </div>
    </div>
  );
}