import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Link } from "wouter";
import { Clock3, Crosshair, ExternalLink, MapPin, Minus, Plus } from "lucide-react";
import type { Incident, SafetyFacility } from "@workspace/api-client-react";

type IncidentMapProps = {
  incidents: Incident[];
  facilities: SafetyFacility[];
  userCoords: { latitude: number; longitude: number } | null;
  selectedId: string | null;
  onSelectMarker: (id: string) => void;
  isDark: boolean;
  categoryLabel: (category: string) => string;
  timeAgo: (value?: string) => string;
};

const DEFAULT_CENTER: [number, number] = [40.7465, -73.9885];
const LIGHT_TILES = "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png";
const DARK_TILES = "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png";
const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>';

function severityClass(severity: string) {
  const upper = severity.toUpperCase();
  if (upper === "CRITICAL") return "pin-critical";
  if (upper === "HIGH") return "pin-high";
  if (upper === "MEDIUM") return "pin-medium";
  return "pin-low";
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function IncidentMap({
  incidents,
  facilities,
  userCoords,
  selectedId,
  onSelectMarker,
  isDark,
  categoryLabel,
  timeAgo,
}: IncidentMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const facilitiesLayerRef = useRef<L.LayerGroup | null>(null);
  const userLayerRef = useRef<L.LayerGroup | null>(null);
  const markerButtonsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const onSelectRef = useRef(onSelectMarker);
  onSelectRef.current = onSelectMarker;

  const validIncidents = useMemo(
    () =>
      incidents.filter(
        (inc): inc is Incident & { latitude: number; longitude: number } =>
          typeof inc.latitude === "number" &&
          Number.isFinite(inc.latitude) &&
          typeof inc.longitude === "number" &&
          Number.isFinite(inc.longitude),
      ),
    [incidents],
  );

  const selectedIncident = useMemo(
    () => validIncidents.find((inc) => inc.id === selectedId) ?? null,
    [validIncidents, selectedId],
  );

  // Initialize Leaflet map once
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: DEFAULT_CENTER,
      zoom: 14,
      zoomControl: false,
      attributionControl: true,
    });

    const tiles = L.tileLayer(isDark ? DARK_TILES : LIGHT_TILES, {
      attribution: TILE_ATTRIBUTION,
      maxZoom: 19,
      subdomains: "abcd",
    }).addTo(map);

    const facilitiesLayer = L.layerGroup().addTo(map);
    const userLayer = L.layerGroup().addTo(map);
    const markersLayer = L.layerGroup().addTo(map);

    mapRef.current = map;
    tileLayerRef.current = tiles;
    facilitiesLayerRef.current = facilitiesLayer;
    userLayerRef.current = userLayer;
    markersLayerRef.current = markersLayer;

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    resizeObserver.observe(el);

    return () => {
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      markersLayerRef.current = null;
      facilitiesLayerRef.current = null;
      userLayerRef.current = null;
    };
  }, []);

  // Swap tile layer on dark mode toggle
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    tileLayerRef.current = L.tileLayer(isDark ? DARK_TILES : LIGHT_TILES, {
      attribution: TILE_ATTRIBUTION,
      maxZoom: 19,
      subdomains: "abcd",
    }).addTo(map);
  }, [isDark]);

  // Render user location marker
  useEffect(() => {
    const layer = userLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    const point: [number, number] = userCoords
      ? [userCoords.latitude, userCoords.longitude]
      : [40.7484, -73.9857];

    const icon = L.divIcon({
      className: "sw-user-marker-wrap",
      html: `<span class="sw-user-dot" aria-hidden="true"></span>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    });
    L.marker(point, { icon, interactive: false, zIndexOffset: 200 }).addTo(layer);
  }, [userCoords]);

  // Render nearby safety facility dots
  useEffect(() => {
    const layer = facilitiesLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    for (const f of facilities) {
      if (!Number.isFinite(f.latitude) || !Number.isFinite(f.longitude)) continue;
      const icon = L.divIcon({
        className: "sw-facility-marker-wrap",
        html: `<span class="sw-facility-dot" title="${escapeHtml(f.name || "Safety facility")}">+</span>`,
        iconSize: [20, 20],
        iconAnchor: [10, 10],
      });
      L.marker([f.latitude as number, f.longitude as number], {
        icon,
        interactive: false,
        zIndexOffset: 100,
      }).addTo(layer);
    }
  }, [facilities]);

  // Render incident markers with keyboard navigation and bidirectional sync
  useEffect(() => {
    const layer = markersLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    markerButtonsRef.current.clear();

    const orderedIds = validIncidents.map((inc) => inc.id);

    validIncidents.forEach((incident, idx) => {
      const isSelected = incident.id === selectedId;
      const sevCls = severityClass(incident.severity);
      const label = `Incident marker ${idx + 1} of ${validIncidents.length}: ${incident.title}, ${incident.severity} severity, ${categoryLabel(incident.category)}`;

      const icon = L.divIcon({
        className: "sw-pin-wrapper",
        html: `<button type="button" class="sw-pin ${sevCls} ${isSelected ? "is-selected" : ""}" aria-label="${escapeHtml(label)}" aria-pressed="${isSelected ? "true" : "false"}" data-testid="map-marker-${escapeHtml(incident.id)}" data-incident-id="${escapeHtml(incident.id)}"><span class="sw-pin-core">${idx + 1}</span></button>`,
        iconSize: [34, 34],
        iconAnchor: [17, 17],
      });

      const marker = L.marker([incident.latitude, incident.longitude], {
        icon,
        keyboard: false, // The inner <button> handles keyboard focus & activation
        zIndexOffset: isSelected ? 1000 : 400 + idx,
      }).addTo(layer);

      const element = marker.getElement();
      const button = element?.querySelector("button") as HTMLButtonElement | null;
      if (button) {
        markerButtonsRef.current.set(incident.id, button);

        button.addEventListener("click", (event) => {
          event.stopPropagation();
          onSelectRef.current(incident.id);
        });

        button.addEventListener("keydown", (event) => {
          const currentIndex = orderedIds.indexOf(incident.id);
          if (event.key === "ArrowRight" || event.key === "ArrowDown") {
            event.preventDefault();
            const nextId = orderedIds[(currentIndex + 1) % orderedIds.length];
            if (nextId) markerButtonsRef.current.get(nextId)?.focus();
          } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
            event.preventDefault();
            const prevId = orderedIds[(currentIndex - 1 + orderedIds.length) % orderedIds.length];
            if (prevId) markerButtonsRef.current.get(prevId)?.focus();
          } else if (event.key === "Home") {
            event.preventDefault();
            const firstId = orderedIds[0];
            if (firstId) markerButtonsRef.current.get(firstId)?.focus();
          } else if (event.key === "End") {
            event.preventDefault();
            const lastId = orderedIds[orderedIds.length - 1];
            if (lastId) markerButtonsRef.current.get(lastId)?.focus();
          } else if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onSelectRef.current(incident.id);
          }
        });
      }
    });
  }, [validIncidents, selectedId, categoryLabel]);

  // Pan and center map whenever selectedIncident changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedIncident) return;
    map.flyTo([selectedIncident.latitude, selectedIncident.longitude], Math.max(map.getZoom(), 15), {
      duration: 0.45,
    });
  }, [selectedIncident]);

  function handleFitAll() {
    const map = mapRef.current;
    if (!map) return;
    if (validIncidents.length > 0) {
      const bounds = L.latLngBounds(
        validIncidents.map((inc) => [inc.latitude, inc.longitude] as [number, number]),
      );
      if (userCoords) {
        bounds.extend([userCoords.latitude, userCoords.longitude]);
      }
      map.fitBounds(bounds.pad(0.18), { maxZoom: 15, animate: true });
    } else {
      map.flyTo(
        userCoords ? [userCoords.latitude, userCoords.longitude] : DEFAULT_CENTER,
        14,
        { duration: 0.4 },
      );
    }
  }

  return (
    <section
      className="map-pane"
      aria-label="Interactive nearby incidents map"
      data-testid="dashboard-map-pane"
    >
      <div className="map-topbar">
        <div className="map-legend" aria-label="Severity legend">
          <span className="legend-dot pin-critical" /> Critical
          <span className="legend-dot pin-high" /> High
          <span className="legend-dot pin-medium" /> Medium
          <span className="legend-dot pin-low" /> Low
        </div>
        <div className="map-controls" role="group" aria-label="Map controls">
          <button
            type="button"
            className="map-ctrl-btn"
            aria-label="Zoom in"
            onClick={() => mapRef.current?.zoomIn()}
            data-testid="button-map-zoom-in"
          >
            <Plus size={15} />
          </button>
          <button
            type="button"
            className="map-ctrl-btn"
            aria-label="Zoom out"
            onClick={() => mapRef.current?.zoomOut()}
            data-testid="button-map-zoom-out"
          >
            <Minus size={15} />
          </button>
          <button
            type="button"
            className="map-ctrl-btn"
            aria-label="Fit all incident markers"
            onClick={handleFitAll}
            data-testid="button-map-fit"
          >
            <Crosshair size={15} />
          </button>
        </div>
      </div>

      <div
        ref={containerRef}
        className="leaflet-canvas"
        role="region"
        aria-label="Incident map canvas. Tab to focus incident markers and use arrow keys to step between pins."
        data-testid="incident-map-canvas"
      />

      {selectedIncident && (
        <div
          className="map-selected-card"
          role="status"
          aria-live="polite"
          data-testid="map-selected-summary"
        >
          <div className="map-selected-head">
            <span className={`severity-tag severity-${selectedIncident.severity.toLowerCase()}`}>
              {selectedIncident.severity}
            </span>
            <span className="map-selected-cat">{categoryLabel(selectedIncident.category)}</span>
            <small className="map-selected-time">
              <Clock3 size={12} /> {timeAgo(selectedIncident.createdAt)}
            </small>
          </div>
          <h3>{selectedIncident.title}</h3>
          <p className="map-selected-address">
            <MapPin size={13} /> {selectedIncident.address || `${selectedIncident.latitude.toFixed(4)}, ${selectedIncident.longitude.toFixed(4)}`}
          </p>
          {selectedIncident.description && (
            <p className="map-selected-desc">{selectedIncident.description}</p>
          )}
          <div className="map-selected-actions">
            <span className="coords-mono">
              {selectedIncident.latitude.toFixed(4)}, {selectedIncident.longitude.toFixed(4)}
            </span>
            <Link
              href={`/incident_feed/${selectedIncident.id}`}
              className="text-action"
              data-testid="link-selected-incident-detail"
            >
              Full report <ExternalLink size={13} />
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
