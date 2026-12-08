import type { UpdateLocationInput } from "@project/domain/src/zod_schemas/location";

export type Coordinates = UpdateLocationInput;

export type DeviceLocationFailure = "unsupported" | "denied" | "unavailable" | "timeout";

export class DeviceLocationError extends Error {
  constructor(readonly reason: DeviceLocationFailure) {
    super(`Device location failed: ${reason}`);
  }
}

export type DevicePosition = {
  coordinates: Coordinates;
  // The browser's estimate of how far off the point may be, in metres; null
  // if it reported none.
  accuracyMeters: number | null;
};

// Shared by the location picker, the SOS button and the map. Call it only from
// a user action: browsers penalize permission prompts on page load.
export async function getDeviceLocation(timeoutMs = 10_000): Promise<Coordinates> {
  return (await getDevicePosition(timeoutMs)).coordinates;
}

// The same lookup, with the accuracy the browser reported, for callers that
// warn about an imprecise fix (the location picker).
export function getDevicePosition(timeoutMs = 10_000): Promise<DevicePosition> {
  return new Promise((resolve, reject) => {
    // Geolocation needs a secure context (localhost or HTTPS).
    if (typeof navigator === "undefined" || !navigator.geolocation || !window.isSecureContext) {
      reject(new DeviceLocationError("unsupported"));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        resolve({
          coordinates: { latitude: coords.latitude, longitude: coords.longitude },
          accuracyMeters:
            typeof coords.accuracy === "number" && Number.isFinite(coords.accuracy) && coords.accuracy >= 0
              ? coords.accuracy
              : null,
        }),
      (error) => {
        const reason: DeviceLocationFailure =
          error.code === error.PERMISSION_DENIED
            ? "denied"
            : error.code === error.TIMEOUT
              ? "timeout"
              : "unavailable";
        reject(new DeviceLocationError(reason));
      },
      { timeout: timeoutMs, maximumAge: 60_000 }
    );
  });
}
