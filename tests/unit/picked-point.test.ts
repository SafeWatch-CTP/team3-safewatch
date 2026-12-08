import { describe, expect, it } from "vitest";
import {
  formatAccuracy,
  isImpreciseDevice,
  methodLabel,
  type PickedPoint,
} from "../../apps/web/app/_components/picked-point";

const EMPIRE = { latitude: 40.7484, longitude: -73.9857 };

const ADDRESS_PIN: PickedPoint = {
  coordinates: EMPIRE,
  method: "address",
  label: "Empire State Building, 350 5th Avenue, Manhattan, New York 10118",
  source: "photon",
};

describe("methodLabel", () => {
  it.each<[PickedPoint, string]>([
    [ADDRESS_PIN, "Using the address you entered"],
    [{ coordinates: EMPIRE, method: "device" }, "Using your device location"],
    [{ coordinates: EMPIRE, method: "pasted" }, "Using the coordinates you entered"],
  ])("labels %j", (point, label) => {
    expect(methodLabel(point)).toBe(label);
  });
});

describe("imprecise device locations", () => {
  function device(accuracyMeters: number | null | undefined): PickedPoint {
    return { coordinates: EMPIRE, method: "device", accuracyMeters };
  }

  it.each<[string, PickedPoint | null, boolean]>([
    ["35 m", device(35), false],
    ["exactly 100 m", device(100), false],
    ["100.5 m", device(100.5), true],
    ["850 m", device(850), true],
    ["no reported accuracy", device(null), true],
    ["accuracy never recorded", device(undefined), true],
    ["an address pick", ADDRESS_PIN, false],
    ["no point", null, false],
  ])("%s is imprecise: %s", (_name, point, expected) => {
    expect(isImpreciseDevice(point)).toBe(expected);
  });

  it.each([
    [101.4, "110 m"],
    [850, "850 m"],
    [991, "1.0 km"],
    [1000, "1.0 km"],
    [1234, "1.3 km"],
    [12_000, "12.0 km"],
  ])("rounds %d m up to %s", (meters, text) => {
    expect(formatAccuracy(meters)).toBe(text);
  });

  it.each<[PickedPoint, string]>([
    [device(850), "Using your device location, accurate to about 850 m"],
    [device(35), "Using your device location"],
    [device(null), "Using your device location"],
  ])("labels a saved %j", (point, label) => {
    expect(methodLabel(point)).toBe(label);
  });
});
