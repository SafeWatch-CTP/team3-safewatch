"use client";

// The tap-to-pick map in the "Choose a location" panel. Browser-only (Leaflet
// touches window on import), so location-picker.tsx loads it with
// ssr: false. It is separate from the incident map, so a tap meant for an
// incident pin can't move the user's location.
// Behavior: docs/specs/location/user-location.md.
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useState } from "react";
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";
import type { Coordinates } from "./device-location";

const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const PIN_SIZE = 24;
const CITY_ZOOM = 12;
const STREET_ZOOM = 16;

const PIN_ICON = L.divIcon({
  className: "location-pick-pin",
  html: '<span class="incident-pin__dot" style="background-color:#3658e7" aria-hidden="true"></span>',
  iconSize: [PIN_SIZE, PIN_SIZE],
  iconAnchor: [PIN_SIZE / 2, PIN_SIZE / 2],
});

// About 0.1 m; more digits only add noise to the coordinates shown and saved.
function round(value: number) {
  return Math.round(value * 1e6) / 1e6;
}

function PickOnClick({ onPick }: { onPick: (point: Coordinates) => void }) {
  useMapEvents({
    click(event) {
      // A world-wrapped map can report longitudes past ±180.
      const { lat, lng } = event.latlng.wrap();
      onPick({ latitude: round(lat), longitude: round(lng) });
    },
  });
  return null;
}

// Moves the view to a point that came from somewhere other than a tap (an
// address match). A tapped point is already in view, so the map stays put.
function FollowPoint({ point, follow }: { point: Coordinates | null; follow: boolean }) {
  const map = useMap();
  useEffect(() => {
    if (point && follow) {
      map.setView([point.latitude, point.longitude], Math.max(map.getZoom(), STREET_ZOOM));
    }
  }, [map, point, follow]);
  return null;
}

function MapName({ label }: { label: string }) {
  const map = useMap();
  useEffect(() => {
    const container = map.getContainer();
    container.setAttribute("role", "region");
    container.setAttribute("aria-label", label);
  }, [map, label]);
  return null;
}

export type LocationMapPickerProps = {
  // Where the map opens: the saved location, else New York City.
  start: Coordinates;
  startIsSaved: boolean;
  point: Coordinates | null;
  // True when the point came from an address, so the map should move to it.
  follow: boolean;
  onPick: (point: Coordinates) => void;
};

export function LocationMapPicker({ start, startIsSaved, point, follow, onPick }: LocationMapPickerProps) {
  const [tilesFailed, setTilesFailed] = useState(false);

  return (
    <div className="space-y-1">
      <MapContainer
        center={[start.latitude, start.longitude]}
        zoom={startIsSaved ? STREET_ZOOM : CITY_ZOOM}
        scrollWheelZoom={false}
        // Pointer-only: keyboard users pick by address or coordinates, so the
        // map isn't a tab stop.
        keyboard={false}
        className="isolate h-56 w-full cursor-crosshair rounded-lg border border-border"
      >
        <MapName label="Map for picking a point. Click or tap to place the pin." />
        <PickOnClick onPick={onPick} />
        <FollowPoint point={point} follow={follow} />
        <TileLayer
          url={TILE_URL}
          attribution={ATTRIBUTION}
          eventHandlers={{ tileerror: () => setTilesFailed(true) }}
        />
        {point && (
          <Marker
            position={[point.latitude, point.longitude]}
            icon={PIN_ICON}
            interactive={false}
            keyboard={false}
          />
        )}
      </MapContainer>
      <p role="status" className="text-xs text-muted">
        {tilesFailed ? "Map tiles couldn't load. Find an address or enter coordinates instead." : ""}
      </p>
    </div>
  );
}
