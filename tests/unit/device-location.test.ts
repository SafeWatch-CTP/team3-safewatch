import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DeviceLocationError,
  getDeviceLocation,
  getDevicePosition,
} from "../../apps/web/app/_components/device-location";

const PERMISSION_DENIED = 1;
const POSITION_UNAVAILABLE = 2;
const TIMEOUT = 3;

type Coords = { latitude: number; longitude: number; accuracy?: unknown };

// A browser whose Geolocation answers with the given coordinates, or fails
// with the given error code.
function stubBrowser(answer: { coords: Coords } | { code: number }, secure = true) {
  vi.stubGlobal("window", { isSecureContext: secure });
  vi.stubGlobal("navigator", {
    geolocation: {
      getCurrentPosition: (ok: (position: { coords: Coords }) => void, fail: (error: object) => void) => {
        if ("coords" in answer) ok(answer);
        else fail({ code: answer.code, PERMISSION_DENIED, POSITION_UNAVAILABLE, TIMEOUT });
      },
    },
  });
}

describe("device location", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns the coordinates with the reported accuracy", async () => {
    stubBrowser({ coords: { latitude: 40.7484, longitude: -73.9857, accuracy: 850 } });

    await expect(getDevicePosition()).resolves.toEqual({
      coordinates: { latitude: 40.7484, longitude: -73.9857 },
      accuracyMeters: 850,
    });
  });

  it.each([undefined, Number.NaN, -5, "850"])("reports accuracy %j as null", async (accuracy) => {
    stubBrowser({ coords: { latitude: 40.7484, longitude: -73.9857, accuracy } });

    await expect(getDevicePosition()).resolves.toMatchObject({ accuracyMeters: null });
  });

  it("keeps getDeviceLocation to coordinates only", async () => {
    stubBrowser({ coords: { latitude: 40.7484, longitude: -73.9857, accuracy: 850 } });

    await expect(getDeviceLocation()).resolves.toEqual({ latitude: 40.7484, longitude: -73.9857 });
  });

  it.each([
    [PERMISSION_DENIED, "denied"],
    [TIMEOUT, "timeout"],
    [POSITION_UNAVAILABLE, "unavailable"],
  ])("reports error code %i as %s", async (code, reason) => {
    stubBrowser({ code });

    await expect(getDevicePosition()).rejects.toMatchObject({ reason });
    await expect(getDeviceLocation()).rejects.toBeInstanceOf(DeviceLocationError);
  });

  it("reports an insecure page as unsupported", async () => {
    stubBrowser({ coords: { latitude: 40.7484, longitude: -73.9857, accuracy: 10 } }, false);

    await expect(getDevicePosition()).rejects.toMatchObject({ reason: "unsupported" });
  });
});
