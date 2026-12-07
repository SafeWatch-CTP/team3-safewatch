// The point picked in the location panel: where it is, what produced it,
// and how dragging its pin changes it.
// Behavior: docs/specs/location/user-location.md (Dragging the pin).
import type { GeocodeSource } from "@project/services";
import type { Coordinates } from "./device-location";

// "pasted": coordinates typed or pasted (or read from a map link) in the
// address field; "coordinates": the separate coordinate form.
export type Method = "device" | "address" | "map" | "coordinates" | "pasted";

export type PickedPoint = {
  coordinates: Coordinates;
  method: Method;
  // Address matches only.
  label?: string;
  source?: GeocodeSource;
  // An address pin the user dragged off the matched point.
  adjusted?: boolean;
};

const METHOD_LABELS: Record<Method, string> = {
  device: "Using your device location",
  address: "Using the address you entered",
  map: "Using the point you picked on the map",
  coordinates: "Using the coordinates you entered",
  pasted: "Using the coordinates you entered",
};

// The line shown once the point is saved.
export function methodLabel(point: PickedPoint): string {
  const label = METHOD_LABELS[point.method];
  return point.method === "address" && point.adjusted ? `${label}, pin adjusted` : label;
}

// A dragged address pin keeps its address, marked adjusted; any other
// dragged pin is a map pick.
export function movePin(point: PickedPoint | null, coordinates: Coordinates): PickedPoint {
  if (point?.method === "address") {
    return { ...point, coordinates, adjusted: true };
  }
  return { coordinates, method: "map" };
}
