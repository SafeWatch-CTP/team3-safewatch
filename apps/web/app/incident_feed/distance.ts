// Straight-line distance between two points, and the wording for it. Pure, so
// the unit tests cover it without a browser or a geolocation stub.
// Behavior: docs/specs/location/distance-to-incident.md.

const EARTH_RADIUS_MILES = 3958.8;

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/** Great-circle miles between two points. */
export function milesBetween(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const deltaLat = toRadians(bLat - aLat);
  const deltaLng = toRadians(bLng - aLng);
  const haversine =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(toRadians(aLat)) * Math.cos(toRadians(bLat)) * Math.sin(deltaLng / 2) ** 2;
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.sqrt(haversine));
}

/**
 * Under a tenth of a mile the exact figure says more than it knows, so it
 * reads as a bound. One decimal is useful up to walking-and-bus range; past
 * ten miles the decimal is noise.
 */
export function distanceLabel(miles: number): string {
  if (miles < 0.1) return "<0.1 mi away";
  if (miles < 10) return `${miles.toFixed(1)} mi away`;
  return `${Math.round(miles)} mi away`;
}
