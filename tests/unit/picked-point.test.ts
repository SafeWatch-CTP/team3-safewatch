import { describe, expect, it } from "vitest";
import {
  formatAccuracy,
  isImpreciseDevice,
  methodLabel,
  movePin,
  type PickedPoint,
} from "../../apps/web/app/_components/picked-point";

const EMPIRE = { latitude: 40.7484, longitude: -73.9857 };
const ENTRANCE = { latitude: 40.74851, longitude: -73.98571 };

const ADDRESS_PIN: PickedPoint = {
  coordinates: EMPIRE,
  method: "address",
  label: "Empire State Building, 350 5th Avenue, Manhattan, New York 10118",
  source: "photon",
};

describe("movePin", () => {
  it("keeps a dragged address pin's address and marks it adjusted", () => {
    expect(movePin(ADDRESS_PIN, ENTRANCE)).toEqual({ ...ADDRESS_PIN, coordinates: ENTRANCE, adjusted: true });
  });

  it("keeps the address through a second drag", () => {
    const once = movePin(ADDRESS_PIN, ENTRANCE);
    const twice = movePin(once, EMPIRE);

    expect(twice).toEqual({ ...ADDRESS_PIN, coordinates: EMPIRE, adjusted: true });
  });

  it.each<PickedPoint["method"]>(["map", "pasted", "coordinates", "device"])(
    "turns a dragged %s pin into a map pick",
    (method) => {
      expect(movePin({ coordinates: EMPIRE, method }, ENTRANCE)).toEqual({ coordinates: ENTRANCE, method: "map" });
    }
  );

  it("makes a map pick when there was no point", () => {
    expect(movePin(null, ENTRANCE)).toEqual({ coordinates: ENTRANCE, method: "map" });
  });
});

describe("methodLabel", () => {
  it.each<[PickedPoint, string]>([
    [ADDRESS_PIN, "Using the address you entered"],
    [movePin(ADDRESS_PIN, ENTRANCE), "Using the address you entered, pin adjusted"],
    [movePin({ coordinates: EMPIRE, method: "pasted" }, ENTRANCE), "Using the point you picked on the map"],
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
    ["a map pick", { coordinates: EMPIRE, method: "map" }, false],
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

  it("drops the accuracy when the pin is dragged", () => {
    expect(movePin(device(850), ENTRANCE)).toEqual({ coordinates: ENTRANCE, method: "map" });
  });
});
