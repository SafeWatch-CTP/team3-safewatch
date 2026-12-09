import { describe, expect, it } from "vitest";
import { milesBetween } from "../../packages/domain/src/geo";

// The Still there radius is 0.5 mi (docs/specs/incidents/still-there.md).
// A degree of latitude is ~69.05 mi anywhere on Earth, so a due-north offset
// gives a known distance to check the formula against at that boundary.
const MILES_PER_DEGREE_LAT = 69.05;
const TIMES_SQUARE = { lat: 40.758, lng: -73.9855 };

const northBy = (miles: number) => milesBetween(
  TIMES_SQUARE.lat,
  TIMES_SQUARE.lng,
  TIMES_SQUARE.lat + miles / MILES_PER_DEGREE_LAT,
  TIMES_SQUARE.lng,
);

describe("milesBetween at the Still there radius", () => {
  it("puts a point 0.49 mi north inside half a mile", () => {
    expect(northBy(0.49)).toBeLessThan(0.5);
  });

  it("puts a point 0.51 mi north outside half a mile", () => {
    expect(northBy(0.51)).toBeGreaterThan(0.5);
  });

  it("is accurate to a few hundredths of a mile at that range", () => {
    expect(northBy(0.5)).toBeCloseTo(0.5, 2);
  });
});
