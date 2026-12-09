import { describe, expect, it } from "vitest";
import { milesBetween } from "../../packages/domain/src/geo";
import { distanceLabel } from "../../apps/web/app/incident_feed/distance";

// Landmarks with distances that can be checked against a map.
const TIMES_SQUARE = { lat: 40.758, lng: -73.9855 };
const EMPIRE_STATE = { lat: 40.7484, lng: -73.9857 };
const CONEY_ISLAND = { lat: 40.5749, lng: -73.9857 };

const between = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  milesBetween(a.lat, a.lng, b.lat, b.lng);

describe("milesBetween", () => {
  it("is zero for the same point", () => {
    expect(between(TIMES_SQUARE, TIMES_SQUARE)).toBe(0);
  });

  it("measures a known short hop: Times Square to the Empire State Building", () => {
    // ~0.66 mi due south along one avenue.
    expect(between(TIMES_SQUARE, EMPIRE_STATE)).toBeCloseTo(0.66, 1);
  });

  it("measures a known long hop: Times Square to Coney Island", () => {
    // ~12.65 mi down the length of Brooklyn.
    expect(between(TIMES_SQUARE, CONEY_ISLAND)).toBeCloseTo(12.65, 2);
  });

  it("does not care which point is given first", () => {
    expect(between(TIMES_SQUARE, CONEY_ISLAND)).toBeCloseTo(between(CONEY_ISLAND, TIMES_SQUARE), 6);
  });

  it("is a straight line, not a sum of the two legs through a third point", () => {
    // The triangle inequality: via Coney Island is strictly longer.
    const direct = between(TIMES_SQUARE, EMPIRE_STATE);
    const viaConeyIsland = between(TIMES_SQUARE, CONEY_ISLAND) + between(CONEY_ISLAND, EMPIRE_STATE);
    expect(direct).toBeLessThan(viaConeyIsland);
  });
});

describe("distanceLabel", () => {
  it("reads as a bound under a tenth of a mile", () => {
    expect(distanceLabel(0)).toBe("<0.1 mi away");
    expect(distanceLabel(0.04)).toBe("<0.1 mi away");
    expect(distanceLabel(0.0999)).toBe("<0.1 mi away");
  });

  it("carries one decimal from a tenth of a mile up to ten", () => {
    expect(distanceLabel(0.1)).toBe("0.1 mi away");
    expect(distanceLabel(0.44)).toBe("0.4 mi away");
    expect(distanceLabel(9.94)).toBe("9.9 mi away");
  });

  it("drops the decimal at ten miles and above", () => {
    expect(distanceLabel(10)).toBe("10 mi away");
    expect(distanceLabel(12.3)).toBe("12 mi away");
    expect(distanceLabel(12.6)).toBe("13 mi away");
  });

  it("never prints a bare number without saying what it means", () => {
    for (const miles of [0, 0.05, 0.5, 5, 9.99, 10, 40]) {
      expect(distanceLabel(miles)).toMatch(/ mi away$/);
    }
  });

  it("labels a real pair of points, end to end", () => {
    expect(distanceLabel(between(TIMES_SQUARE, EMPIRE_STATE))).toBe("0.7 mi away");
  });
});
