"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { GeocodeSource } from "@project/services";
import { AddressCombobox } from "./address-combobox";
import {
  DeviceLocationError,
  getDevicePosition,
  type Coordinates,
  type DeviceLocationFailure,
} from "./device-location";
import type { AddressResult } from "./geocode-request";
import { putLocation } from "./location-request";
import { formatAccuracy, isImpreciseDevice, type PickedPoint } from "./picked-point";
import {
  browserStorage,
  loadRecentAddresses,
  rememberAddress,
  type RecentAddress,
} from "./recent-addresses";

// One status instead of several booleans, so "saving" and "error" can't both
// be true. The diagram is in docs/specs/location/user-location.md (UI states).
type Status = "idle" | "locating" | "finding" | "saving" | "saved" | "error";
type Point = PickedPoint;

const NEW_YORK_CITY: Coordinates = { latitude: 40.7128, longitude: -74.006 };

const FALLBACK_REASONS: Record<DeviceLocationFailure, string> = {
  denied: "Location permission was denied.",
  timeout: "Your device took too long to find your location.",
  unavailable: "Your device couldn't determine its location.",
  unsupported: "This browser can't share your location here.",
};

// Floating over the map, so every surface is glass over the tiles and the
// radii step inward: pill bar, rounded-2xl notes, pill buttons
// (docs/specs/design-system.md).
const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const GLASS =
  "border border-border bg-surface/95 shadow-[0_6px_24px_rgba(38,59,152,0.18)] backdrop-blur";
// The field inside has no outline of its own (a ring inside a pill reads as a
// box), so the bar takes the house outline while the field has keyboard focus.
const BAR = `flex items-center gap-1 rounded-full py-1 pl-3 pr-1 ${GLASS} has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-accent`;
const NOTE = `rounded-2xl px-3 py-2 text-sm ${GLASS}`;
const PRIMARY_BUTTON =
  `min-h-11 rounded-full bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-strong disabled:opacity-50 ${FOCUS}`;
// 44px target, per the design system's note that the app doesn't guarantee
// this yet; new controls shouldn't add to that debt.
const ICON_BUTTON =
  `grid size-11 shrink-0 place-items-center rounded-full text-accent aria-disabled:opacity-50 ${FOCUS}`;

// Decorative: each control's name is its text. /public/icons has no pin or
// locate PNG yet, so these stay inline until it does.
function PinGlyph() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0 fill-current">
      <path d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5Z" />
    </svg>
  );
}

function LocateGlyph() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <circle cx="12" cy="12" r="7" />
      <circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none" />
      <path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3" strokeLinecap="round" />
    </svg>
  );
}

function formatCoordinates({ latitude, longitude }: Coordinates) {
  return `${latitude}, ${longitude}`;
}

// userId only keys the browser's recent-address list; no request sends it.
export function LocationPicker({ userId }: { userId: string }) {
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState<string | null>(null);
  // An imprecise device fix waits here for the user to accept it; a failed
  // save keeps its point so the retry doesn't start over.
  const [pending, setPending] = useState<Point | null>(null);
  const [saved, setSaved] = useState<Point | null>(null);
  const [recent, setRecent] = useState<RecentAddress[]>([]);
  const [fill, setFill] = useState<string | null>(null);
  const [focusField, setFocusField] = useState(0);

  // Read after mount: the server render has no localStorage.
  useEffect(() => {
    setRecent(loadRecentAddresses(browserStorage(), userId));
  }, [userId]);

  // A device lookup the user walked away from must not overwrite later state.
  const locateRequest = useRef(0);
  const deviceButton = useRef<HTMLButtonElement>(null);
  // Bumped when the device or a save overtakes a pending "Find".
  const [cancelFind, setCancelFind] = useState(0);
  // Set synchronously, so a second click or Enter that lands before React
  // re-renders (and disables the control) still can't send a second save.
  const saveInFlight = useRef(false);

  function abandonFind() {
    setCancelFind((current) => current + 1);
  }

  const onFindingChange = useCallback((finding: boolean) => {
    setStatus((current) => (finding ? "finding" : current === "finding" ? "idle" : current));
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
        const stored = { ...point, coordinates: result.location };
        setSaved(stored);
        setPending(null);
        setStatus("saved");
        // The field names the place that was saved, not the typed query.
        setFill(stored.label ?? formatCoordinates(stored.coordinates));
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
    // aria-disabled rather than disabled while busy, so the button keeps
    // the focus it was pressed with; presses are ignored here instead.
    if (saving || status === "locating") return;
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
      setMessage(`${FALLBACK_REASONS[reason]} Type an address instead.`);
      setPending(null);
      setStatus("error");
    }
  }

  // A device fix less precise than 100 m waits for the user to accept it
  // rather than being saved (spec: Imprecise device locations).
  function askToConfirmDevice(point: Point, accuracyMeters: number | null) {
    setPending(point);
    setMessage(
      accuracyMeters === null
        ? "Your device didn't report how accurate its location is, so it hasn't been saved."
        : `Your device's location is only accurate to about ${formatAccuracy(accuracyMeters)}, so it hasn't been saved.`
    );
    setStatus("error");
  }

  // The map's pin has a "Change location" button. There is no panel to open
  // any more, so it puts the cursor in the field instead.
  useEffect(() => {
    const focusTheField = () => setFocusField((current) => current + 1);
    window.addEventListener("safewatch:open-location-panel", focusTheField);
    return () => window.removeEventListener("safewatch:open-location-panel", focusTheField);
  }, []);

  // A picked address or a pasted point saves straight away: the field and
  // its suggestion list are the choosing, so a confirming step would only
  // ask the user to agree with what they just tapped.
  function pickAddress(result: AddressResult, source: GeocodeSource) {
    void save({
      coordinates: { latitude: result.latitude, longitude: result.longitude },
      method: "address",
      label: result.label,
      source,
    });
  }

  function pickPasted(coordinates: Coordinates) {
    void save({ coordinates, method: "pasted" });
  }

  const saving = status === "saving";
  const confirmDevice =
    status === "error" && pending?.method === "device" && isImpreciseDevice(pending)
      ? pending
      : null;
  const retryDevice =
    status === "error" && pending?.method === "device" && !isImpreciseDevice(pending)
      ? pending
      : null;
  const progress =
    status === "locating"
      ? "Finding your location…"
      : status === "finding"
        ? "Looking up that address…"
        : saving
          ? "Saving your location…"
          : null;

  return (
    <section aria-labelledby="location-heading" className="space-y-2">
      <h2 id="location-heading" className="sr-only">
        Your location
      </h2>

      {/* The bar is the whole control: type an address, or press the button
          to use the device. There is nothing else to open. */}
      <div className={BAR}>
        <span className="text-accent">
          <PinGlyph />
        </span>
        <div className="min-w-0 flex-1">
          <AddressCombobox
            variant="bar"
            near={saved?.coordinates ?? NEW_YORK_CITY}
            recent={recent}
            disabled={saving}
            cancelFind={cancelFind}
            fill={fill}
            focusSignal={focusField}
            onFindingChange={onFindingChange}
            onPick={pickAddress}
            onPickCoordinates={pickPasted}
          />
        </div>
        <button
          ref={deviceButton}
          type="button"
          onClick={useDevice}
          aria-disabled={saving || status === "locating" || undefined}
          aria-label="Use my location"
          className={ICON_BUTTON}
        >
          <LocateGlyph />
        </button>
      </div>

      {/* Small print on the map: the saved point itself, for anyone who
          wants to check or copy it. */}
      {saved && (
        <p className="px-3 text-xs text-fg/70 [text-shadow:0_1px_2px_rgb(255_255_255_/_0.9)]">
          {formatCoordinates(saved.coordinates)}
        </p>
      )}

      <div aria-live="polite">
        {progress && <p className={NOTE}>{progress}</p>}
        {/* Announced on save; the field already shows the address, so the
            confirmation isn't repeated on screen. */}
        {status === "saved" && saved && (
          <p className="sr-only">
            Saved: {formatCoordinates(saved.coordinates)}
            {saved.label ? `. ${saved.label}` : ""}
          </p>
        )}
        {message && (
          <div className={`${NOTE} space-y-2 text-muted`}>
            <p>{message}</p>
            {confirmDevice && (
              <button
                type="button"
                onClick={() => {
                  // Saving clears this message, and this button with it.
                  deviceButton.current?.focus();
                  save(confirmDevice);
                }}
                disabled={saving}
                className={PRIMARY_BUTTON}
              >
                Save it as is
              </button>
            )}
            {retryDevice && (
              <button
                type="button"
                onClick={() => {
                  deviceButton.current?.focus();
                  save(retryDevice);
                }}
                className={PRIMARY_BUTTON}
              >
                Retry
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
