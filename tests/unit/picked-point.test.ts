import { describe, expect, it } from "vitest";
import { methodLabel, movePin, type PickedPoint } from "../../apps/web/app/_components/picked-point";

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
