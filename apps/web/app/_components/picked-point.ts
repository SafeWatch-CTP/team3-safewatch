// The point picked in the location panel: where it is and what produced it.
// Behavior: docs/specs/location/user-location.md.
import type { GeocodeSource } from "@project/services";
import type { Coordinates } from "./device-location";

// "pasted": coordinates typed or pasted (or read from a map link) in the
// address field, which is the only way coordinates are entered.
export type Method = "device" | "address" | "pasted";

export type PickedPoint = {
  coordinates: Coordinates;
  method: Method;
  // Address matches only.
  label?: string;
  source?: GeocodeSource;
  // Device locations only: the browser's reported accuracy in metres, or
  // null if it reported none.
  accuracyMeters?: number | null;
};

// A device location less precise than this is shown for confirmation
// instead of being saved (spec: Imprecise device locations).
export const IMPRECISE_ACCURACY_METERS = 100;

export function isImpreciseDevice(point: PickedPoint | null): boolean {
  if (point?.method !== "device") return false;
  const accuracy = point.accuracyMeters;
  return accuracy === null || accuracy === undefined || accuracy > IMPRECISE_ACCURACY_METERS;
}

// Rounded up, so "about" never understates it: "850 m", "1.3 km".
export function formatAccuracy(meters: number): string {
  const tens = Math.ceil(meters / 10) * 10;
  return tens < 1000 ? `${tens} m` : `${(Math.ceil(meters / 100) / 10).toFixed(1)} km`;
}

const METHOD_LABELS: Record<Method, string> = {
  device: "Using your device location",
  address: "Using the address you entered",
  pasted: "Using the coordinates you entered",
};

// The line shown once the point is saved.
export function methodLabel(point: PickedPoint): string {
  const label = METHOD_LABELS[point.method];
  if (isImpreciseDevice(point) && typeof point.accuracyMeters === "number") {
    return `${label}, accurate to about ${formatAccuracy(point.accuracyMeters)}`;
  }
  return label;
}
