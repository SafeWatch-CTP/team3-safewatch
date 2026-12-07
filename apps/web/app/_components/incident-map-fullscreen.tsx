"use client";

// Client boundary for the full-screen map. Separate from incident-map.tsx
// because next/dynamic's `loading` placeholder can't read props, and this
// placeholder has to fill its frame rather than sit in a fixed-height box.
import dynamic from "next/dynamic";
import type { IncidentMapProps } from "./incident-map-leaflet";

const IncidentMapLeaflet = dynamic(
  () => import("./incident-map-leaflet").then((module) => module.IncidentMapLeaflet),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full items-center justify-center bg-panel text-sm text-muted">
        Loading map…
      </div>
    ),
  }
);

export function IncidentMapFullscreen(props: Omit<IncidentMapProps, "fullBleed">) {
  return <IncidentMapLeaflet {...props} fullBleed />;
}
