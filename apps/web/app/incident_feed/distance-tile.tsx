"use client";

import { useEffect, useState } from "react";
import { Crosshair } from "lucide-react";
import { milesBetween } from "@project/domain/src/geo";
import { distanceLabel } from "./distance";

/**
 * One-shot browser location request: asks for the device position once when the
 * tile mounts, never on pan or scroll. Shows a placeholder while the prompt is
 * open, and "Location off" if the person declines or the browser has no
 * geolocation.
 */
export function DistanceTile({
  latitude,
  longitude,
}: {
  latitude?: number | null;
  longitude?: number | null;
}) {
  const hasCoords = Number.isFinite(latitude) && Number.isFinite(longitude);
  const [state, setState] = useState<"pending" | "ready" | "off">("pending");
  const [miles, setMiles] = useState<number | null>(null);

  useEffect(() => {
    if (!hasCoords) return;
    if (!("geolocation" in navigator)) {
      setState("off");
      return;
    }

    let settled = false;

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (settled) return;
        settled = true;
        setMiles(
          milesBetween(pos.coords.latitude, pos.coords.longitude, latitude as number, longitude as number),
        );
        setState("ready");
      },
      () => {
        if (!settled) setState("off");
      },
      { maximumAge: 60000, timeout: 8000 },
    );

    return () => {
      settled = true;
    };
  }, [hasCoords, latitude, longitude]);

  return (
    <div className="rounded-2xl border border-border bg-surface p-3">
      <Crosshair className="h-4 w-4 text-muted" aria-hidden />
      <p className="mt-1.5 text-sm font-semibold text-fg">
        {!hasCoords
          ? "Not available"
          : state === "ready" && miles !== null && Number.isFinite(miles)
          ? distanceLabel(miles)
          : state === "pending"
            ? "Locating…"
            : "Location off"}
      </p>
      <p className="text-xs text-muted">Distance</p>
    </div>
  );
}