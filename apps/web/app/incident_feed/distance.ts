// The wording for a straight-line distance. Pure, so the unit tests cover it
// without a browser or a geolocation stub. The distance itself is
// milesBetween in @project/domain/src/geo.
// Behavior: docs/specs/location/distance-to-incident.md.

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
