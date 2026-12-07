"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { GeocodeSource } from "@project/services";
import { updateLocationSchema } from "@project/domain/src/zod_schemas/location";
import { AddressCombobox } from "./address-combobox";
import {
  DeviceLocationError,
  getDevicePosition,
  type Coordinates,
  type DeviceLocationFailure,
} from "./device-location";
import type { AddressResult } from "./geocode-request";
import { putLocation } from "./location-request";
import {
  formatAccuracy,
  isImpreciseDevice,
  methodLabel,
  movePin,
  type PickedPoint,
} from "./picked-point";
import {
  browserStorage,
  loadRecentAddresses,
  rememberAddress,
  type RecentAddress,
} from "./recent-addresses";

// Leaflet touches window on import, so the map only loads in the browser.
const LocationMapPicker = dynamic(
  () => import("./location-map-picker").then((module) => module.LocationMapPicker),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-56 w-full items-center justify-center rounded-lg border border-border bg-panel text-sm text-muted">
        Loading map…
      </div>
    ),
  }
);

// One status instead of several booleans, so "saving" and "error" can't both
// be true. The diagram is in docs/specs/location/user-location.md (UI states).
type Status = "idle" | "locating" | "choosing" | "finding" | "saving" | "saved" | "error";
type Point = PickedPoint;

const NEW_YORK_CITY: Coordinates = { latitude: 40.7128, longitude: -74.006 };

const FALLBACK_REASONS: Record<DeviceLocationFailure, string> = {
  denied: "Location permission was denied.",
  timeout: "Your device took too long to find your location.",
  unavailable: "Your device couldn't determine its location.",
  unsupported: "This browser can't share your location here.",
};

const CONFIRM_DEVICE_HINT = "Check the pin: drag it to where you are, find an address, or save it as is.";

const SECONDARY_BUTTON =
  "rounded border border-border bg-surface px-3 py-1.5 text-sm disabled:opacity-50";
const PRIMARY_BUTTON =
  "rounded bg-accent px-3 py-1.5 text-sm font-medium text-white hover:bg-accent-strong disabled:opacity-50";
const INPUT = "rounded border border-border bg-surface px-2 py-1";

// An empty field must not become 0, so it is sent to the schema as NaN.
function toNumber(value: string) {
  return value.trim() === "" ? Number.NaN : Number(value);
}

function formatCoordinates({ latitude, longitude }: Coordinates) {
  return `${latitude}, ${longitude}`;
}

// userId only keys the browser's recent-address list; no request sends it.
export function LocationPicker({ userId }: { userId: string }) {
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [showCoordinates, setShowCoordinates] = useState(false);
  // The point picked in the panel, or being saved; kept after a failed save
  // so the user retries without starting over.
  const [pending, setPending] = useState<Point | null>(null);
  const [saved, setSaved] = useState<Point | null>(null);
  const [recent, setRecent] = useState<RecentAddress[]>([]);

  // Read after mount: the server render has no localStorage.
  useEffect(() => {
    setRecent(loadRecentAddresses(browserStorage(), userId));
  }, [userId]);

  // A device lookup the user walked away from must not overwrite later state.
  const locateRequest = useRef(0);
  // Bumped when a map tap, the device, or a save overtakes a pending "Find".
  const [cancelFind, setCancelFind] = useState(0);
  // Set synchronously, so a second click or Enter that lands before React
  // re-renders (and disables the button) still can't send a second save.
  const saveInFlight = useRef(false);
  // A picked address moves focus to "Save this location", so confirming is
  // one more tap or Enter.
  const saveButton = useRef<HTMLButtonElement>(null);
  const focusSaveButton = useRef(false);

  useEffect(() => {
    if (focusSaveButton.current && pending) {
      focusSaveButton.current = false;
      saveButton.current?.focus();
    }
  }, [pending]);

  function abandonFind() {
    setCancelFind((current) => current + 1);
  }

  const onFindingChange = useCallback((finding: boolean) => {
    setStatus((current) =>
      finding && current === "choosing"
        ? "finding"
        : !finding && current === "finding"
          ? "choosing"
          : current
    );
  }, []);

  async function save(point: Point) {
    if (saveInFlight.current) return;
    saveInFlight.current = true;
    abandonFind();
    setPending(point);
    setMessage(null);
    setStatus("saving");

    try {
      const result = await putLocation(point.coordinates);
      if (result.ok) {
        // Only saved addresses are recorded; a picked one may be the wrong building.
        if (point.method === "address" && point.label && point.source) {
          setRecent(
            rememberAddress(browserStorage(), userId, {
              label: point.label,
              ...point.coordinates,
              source: point.source,
            })
          );
        }
        setSaved({ ...point, coordinates: result.location });
        setPending(null);
        setStatus("saved");
        window.dispatchEvent(
          new CustomEvent("safewatch:location-updated", { detail: result.location })
        );
      } else {
        setMessage(result.message);
        setStatus("error");
      }
    } finally {
      saveInFlight.current = false;
    }
  }

  async function useDevice() {
    const request = ++locateRequest.current;
    abandonFind();
    setMessage(null);
    setStatus("locating");

    try {
      const { coordinates, accuracyMeters } = await getDevicePosition();
      if (request !== locateRequest.current) return;
      const point: Point = { coordinates, method: "device", accuracyMeters };
      if (isImpreciseDevice(point)) {
        askToConfirmDevice(point, accuracyMeters);
        return;
      }
      await save(point);
    } catch (error) {
      if (request !== locateRequest.current) return;
      const reason = error instanceof DeviceLocationError ? error.reason : "unavailable";
      setMessage(`${FALLBACK_REASONS[reason]} Find an address or pick a point on the map instead.`);
      setPending(null);
      setStatus("choosing");
    }
  }

  // A device fix less precise than 100 m is pinned for the user to check
  // rather than saved (spec: Imprecise device locations).
  function askToConfirmDevice(point: Point, accuracyMeters: number | null) {
    focusSaveButton.current = true;
    setPending(point);
    setMessage(
      accuracyMeters === null
        ? `Your device didn't report how accurate its location is, so it hasn't been saved. ${CONFIRM_DEVICE_HINT}`
        : `Your device's location is only accurate to about ${formatAccuracy(accuracyMeters)}, so it hasn't been saved. ${CONFIRM_DEVICE_HINT}`
    );
    setStatus("choosing");
  }

  function openChooser() {
    locateRequest.current++;
    setMessage(null);
    // A failed device save has nothing to keep in the panel.
    if (pending?.method === "device") setPending(null);
    setStatus("choosing");
  }

  function pickAddress(result: AddressResult, source: GeocodeSource) {
    if (saveInFlight.current) return;
    focusSaveButton.current = true;
    setPending({
      coordinates: { latitude: result.latitude, longitude: result.longitude },
      method: "address",
      label: result.label,
      source,
    });
    setMessage(null);
    setStatus("choosing");
  }

  function pickPasted(coordinates: Coordinates) {
    if (saveInFlight.current) return;
    focusSaveButton.current = true;
    setPending({ coordinates, method: "pasted" });
    setMessage(null);
    setStatus("choosing");
  }

  function pickOnMap(coordinates: Coordinates) {
    if (saveInFlight.current) return;
    abandonFind();
    setPending({ coordinates, method: "map" });
    setMessage(null);
    setStatus("choosing");
  }

  function dragPin(coordinates: Coordinates) {
    if (saveInFlight.current) return;
    abandonFind();
    setPending((current) => movePin(current, coordinates));
    setMessage(null);
    setStatus("choosing");
  }

  function submitCoordinates(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = updateLocationSchema.safeParse({
      latitude: toNumber(latitude),
      longitude: toNumber(longitude),
    });

    if (!parsed.success) {
      setMessage(parsed.error.issues[0]?.message ?? "Check your coordinates.");
      return;
    }

    void save({ coordinates: parsed.data, method: "coordinates" });
  }

  const saving = status === "saving";
  // The point shown in the panel. A precise device location saves straight
  // away and isn't shown; an imprecise one waits here for confirmation.
  const pinned = pending && (pending.method !== "device" || isImpreciseDevice(pending)) ? pending : null;
  const panelOpen =
    status === "choosing" ||
    status === "finding" ||
    ((status === "saving" || status === "error") && pinned !== null);
  const canSavePin =
    pinned !== null &&
    (pinned.method === "address" ||
      pinned.method === "map" ||
      pinned.method === "pasted" ||
      isImpreciseDevice(pinned));
  const accuracyCircle = pinned && isImpreciseDevice(pinned) ? (pinned.accuracyMeters ?? null) : null;

  return (
    <section
      aria-labelledby="location-heading"
      className="space-y-4 rounded-lg border border-border bg-surface p-6"
    >
      <h2 id="location-heading" className="text-lg font-semibold">
        Your location
      </h2>

      <div aria-live="polite" className="space-y-1 text-sm">
        {status === "locating" && <p>Finding your location…</p>}
        {status === "finding" && <p>Looking up that address…</p>}
        {saving && <p>Saving your location…</p>}
        {status === "saved" && saved && (
          <>
            <p>
              <span className="font-medium">{methodLabel(saved)}</span>:{" "}
              {formatCoordinates(saved.coordinates)}
            </p>
            {saved.label && <p className="text-muted">{saved.label}</p>}
          </>
        )}
        {message && <p className="text-muted">{message}</p>}
      </div>

      {panelOpen && (
        <div className="space-y-4">
          <h3 className="font-semibold">Choose a location</h3>

          <AddressCombobox
            near={saved?.coordinates ?? NEW_YORK_CITY}
            recent={recent}
            disabled={saving}
            cancelFind={cancelFind}
            onFindingChange={onFindingChange}
            onPick={pickAddress}
            onPickCoordinates={pickPasted}
          />

          <LocationMapPicker
            start={saved?.coordinates ?? NEW_YORK_CITY}
            startIsSaved={saved !== null}
            point={pinned?.coordinates ?? null}
            // A dragged pin is already where the user put it.
            follow={pinned !== null && pinned.method !== "map" && !pinned.adjusted}
            accuracyMeters={accuracyCircle}
            draggable={!saving}
            onPick={pickOnMap}
            onDrag={dragPin}
          />
          <p className="text-xs text-muted">
            Click or tap the map to drop a pin, then drag the pin to fine-tune it. Keyboard users
            can find an address or enter coordinates instead.
          </p>

          {canSavePin && pinned && (
            <div className="space-y-2 text-sm">
              {pinned.method === "address" ? (
                <>
                  <p>
                    <span className="font-medium">Matched address:</span> {pinned.label}
                  </p>
                  {pinned.adjusted && (
                    <p className="text-muted">Pin moved to {formatCoordinates(pinned.coordinates)}</p>
                  )}
                </>
              ) : pinned.method === "device" ? (
                <>
                  <p>
                    <span className="font-medium">Device location:</span>{" "}
                    {formatCoordinates(pinned.coordinates)}
                  </p>
                  <p className="text-muted">
                    {typeof pinned.accuracyMeters === "number"
                      ? `Accurate to about ${formatAccuracy(pinned.accuracyMeters)}`
                      : "Accuracy not reported"}
                  </p>
                </>
              ) : (
                <p>
                  <span className="font-medium">Picked point:</span>{" "}
                  {formatCoordinates(pinned.coordinates)}
                </p>
              )}
              {pinned.source === "sample" && (
                <p className="text-muted">
                  Demo lookup: only a few NYC places are recognized in local development.
                </p>
              )}
              <button
                ref={saveButton}
                type="button"
                onClick={() => save(pinned)}
                disabled={saving}
                className={PRIMARY_BUTTON}
              >
                {saving ? "Saving…" : "Save this location"}
              </button>
            </div>
          )}

          {showCoordinates ? (
            <form onSubmit={submitCoordinates} noValidate className="space-y-3">
              <div className="flex flex-wrap gap-4">
                <label className="flex flex-col text-sm">
                  Latitude
                  <input
                    type="number"
                    step="any"
                    value={latitude}
                    onChange={(event) => setLatitude(event.target.value)}
                    placeholder="40.7128"
                    className={INPUT}
                  />
                </label>
                <label className="flex flex-col text-sm">
                  Longitude
                  <input
                    type="number"
                    step="any"
                    value={longitude}
                    onChange={(event) => setLongitude(event.target.value)}
                    placeholder="-74.006"
                    className={INPUT}
                  />
                </label>
              </div>
              <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
                {saving && pending?.method === "coordinates" ? "Saving…" : "Save coordinates"}
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setShowCoordinates(true)}
              disabled={saving}
              className={SECONDARY_BUTTON}
            >
              Enter coordinates
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        {status !== "locating" && !(status === "saved" && saved?.method === "device") && (
          <button type="button" onClick={useDevice} disabled={saving} className={SECONDARY_BUTTON}>
            Use my location
          </button>
        )}
        {!panelOpen && (
          <button type="button" onClick={openChooser} disabled={saving} className={SECONDARY_BUTTON}>
            {status === "locating"
              ? "Choose on map or by address instead"
              : "Choose on map or by address"}
          </button>
        )}
        {/* Other methods, and an imprecise device location, retry from the
            panel, which still holds the point. */}
        {status === "error" && pending?.method === "device" && !isImpreciseDevice(pending) && (
          <button type="button" onClick={() => save(pending)} className={PRIMARY_BUTTON}>
            Retry
          </button>
        )}
      </div>
    </section>
  );
}
