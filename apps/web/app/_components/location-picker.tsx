"use client";

import { useRef, useState, type FormEvent } from "react";
import { updateLocationSchema } from "@project/domain/src/zod_schemas/location";
import {
  DeviceLocationError,
  getDeviceLocation,
  type Coordinates,
  type DeviceLocationFailure,
} from "./device-location";
import { putLocation } from "./location-request";

// One status instead of several booleans, so "saving" and "error" can't both
// be true. The diagram is in docs/specs/location/user-location.md (UI states).
type Status = "idle" | "locating" | "manual" | "saving" | "saved" | "error";
type Source = "device" | "manual";

const FALLBACK_REASONS: Record<DeviceLocationFailure, string> = {
  denied: "Location permission was denied.",
  timeout: "Your device took too long to find your location.",
  unavailable: "Your device couldn't determine its location.",
  unsupported: "This browser can't share your location here.",
};

const SOURCE_LABELS: Record<Source, string> = {
  device: "Using your device location",
  manual: "Using the location you entered",
};

// An empty field must not become 0, so it is sent to the schema as NaN.
function toNumber(value: string) {
  return value.trim() === "" ? Number.NaN : Number(value);
}

export function LocationPicker() {
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [attempt, setAttempt] = useState<{ coordinates: Coordinates; source: Source } | null>(null);
  const [saved, setSaved] = useState<{ coordinates: Coordinates; source: Source } | null>(null);

  // A device lookup the user walked away from must not overwrite later state.
  const locateRequest = useRef(0);
  // Set synchronously, so a second click or Enter that lands before React
  // re-renders (and disables the button) still can't send a second PUT.
  const saveInFlight = useRef(false);

  async function save(coordinates: Coordinates, source: Source) {
    if (saveInFlight.current) return;
    saveInFlight.current = true;
    setAttempt({ coordinates, source });
    setMessage(null);
    setStatus("saving");

    try {
      const result = await putLocation(coordinates);
      if (result.ok) {
        setSaved({ coordinates: result.location, source });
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
    setMessage(null);
    setStatus("locating");

    try {
      const coordinates = await getDeviceLocation();
      if (request !== locateRequest.current) return;
      await save(coordinates, "device");
    } catch (error) {
      if (request !== locateRequest.current) return;
      const reason = error instanceof DeviceLocationError ? error.reason : "unavailable";
      setMessage(`${FALLBACK_REASONS[reason]} Enter your coordinates instead.`);
      setStatus("manual");
    }
  }

  function enterManually() {
    locateRequest.current++;
    setMessage(null);
    setStatus("manual");
  }

  function submitManual(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = updateLocationSchema.safeParse({
      latitude: toNumber(latitude),
      longitude: toNumber(longitude),
    });

    if (!parsed.success) {
      setMessage(parsed.error.issues[0]?.message ?? "Check your coordinates.");
      return;
    }

    void save(parsed.data, "manual");
  }

  const busy = status === "locating" || status === "saving";
  // A typed location stays on screen while it saves and after it fails, so
  // the user can fix it or resubmit without retyping.
  const showForm =
    status === "manual" ||
    (attempt?.source === "manual" && (status === "saving" || status === "error"));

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
        {status === "saving" && <p>Saving your location…</p>}
        {status === "saved" && saved && (
          <p>
            <span className="font-medium">{SOURCE_LABELS[saved.source]}</span>:{" "}
            {saved.coordinates.latitude}, {saved.coordinates.longitude}
          </p>
        )}
        {message && (
          <p className="text-muted">{message}</p>
        )}
      </div>

      {showForm && (
        <form onSubmit={submitManual} noValidate className="space-y-3">
          <div className="flex flex-wrap gap-4">
            <label className="flex flex-col text-sm">
              Latitude
              <input
                type="number"
                step="any"
                value={latitude}
                onChange={(event) => setLatitude(event.target.value)}
                placeholder="40.7128"
                className="rounded border border-border bg-surface px-2 py-1"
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
                className="rounded border border-border bg-surface px-2 py-1"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={status === "saving"}
            className="rounded bg-accent px-3 py-1.5 text-sm font-medium text-white hover:bg-accent-strong disabled:opacity-50"
          >
            {status === "saving" ? "Saving…" : "Save location"}
          </button>
        </form>
      )}

      <div className="flex flex-wrap gap-3">
        {status !== "locating" && !(status === "saved" && saved?.source === "device") && (
          <button
            type="button"
            onClick={useDevice}
            disabled={busy}
            className="rounded border border-border bg-surface px-3 py-1.5 text-sm disabled:opacity-50"
          >
            Use my location
          </button>
        )}
        {!showForm && !(status === "saved" && saved?.source === "manual") && (
          <button
            type="button"
            onClick={enterManually}
            disabled={status === "saving"}
            className="rounded border border-border bg-surface px-3 py-1.5 text-sm disabled:opacity-50"
          >
            {status === "locating" ? "Enter coordinates instead" : "Enter coordinates"}
          </button>
        )}
        {/* A manual attempt retries through the form, which still holds it. */}
        {status === "error" && attempt?.source === "device" && (
          <button
            type="button"
            onClick={() => save(attempt.coordinates, attempt.source)}
            className="rounded bg-accent px-3 py-1.5 text-sm font-medium text-white hover:bg-accent-strong"
          >
            Retry
          </button>
        )}
      </div>
    </section>
  );
}
