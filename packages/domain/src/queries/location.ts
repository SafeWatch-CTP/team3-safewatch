import { getUserLocation, updateUserLocation } from "@project/redis";
import type { UpdateLocationInput } from "../zod_schemas/location";

// Replaces the user's one stored location. No user-exists check yet; see
// docs/specs/location/user-location.md.
export async function saveUserLocation(userId: string, input: UpdateLocationInput) {
  await updateUserLocation({ userId, latitude: input.latitude, longitude: input.longitude });
  return { latitude: input.latitude, longitude: input.longitude };
}

// The saved point for the map's "your location" pin. Redis is a cloud
// dependency (ADR-0012), so an unreachable store means no pin rather than a
// broken page: docs/specs/location/location-on-map.md.
export async function getSavedLocation(userId: string) {
  try {
    return await getUserLocation(userId);
  } catch {
    return null;
  }
}
