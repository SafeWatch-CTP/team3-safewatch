// The browser's one call to POST /api/v1/alerts. Kept out of the dial so it
// can be unit tested with a stubbed fetch, like _components/report-request.ts.
// Behavior: docs/specs/alerts/sos-button.md
import type { Coordinates } from "./device-location";

// `alreadySent` is the cooldown: the contacts were reached a moment ago, so
// the dial reassures rather than alarms. docs/specs/alerts/sos-button.md
export type SosResult =
  | { ok: true; contactCount: number }
  | { ok: false; alreadySent: boolean; message: string };

export const SOS_TIMEOUT_MS = 10_000;

// Every outcome, a request that never answers included, resolves to a
// SosResult, so the tile can't be left reading "Sending…" forever.
export async function postSosAlert(
  coordinates: Coordinates,
  timeoutMs = SOS_TIMEOUT_MS
): Promise<SosResult> {
  let response: Response;
  try {
    response = await fetch("/api/v1/alerts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(coordinates),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      return { ok: false, alreadySent: false, message: "The server took too long to answer. Try calling 911." };
    }
    return {
      ok: false,
      alreadySent: false,
      message: "Couldn't reach the server. Check your connection, or call 911.",
    };
  }

  const body = await response.json().catch(() => null);

  if (response.ok) {
    // One AlertLog row per contact the SOS was recorded for.
    return { ok: true, contactCount: Array.isArray(body?.logs) ? body.logs.length : 0 };
  }

  if (body?.error?.code === "SOS_RECENTLY_TRIGGERED") {
    return { ok: false, alreadySent: true, message: "Your contacts were just alerted." };
  }

  if (body?.error?.code === "NO_EMERGENCY_CONTACTS") {
    return { ok: false, alreadySent: false, message: "Add an emergency contact first, then try again." };
  }

  // 400 carries the first zod issue, 401 the sign-in line, 500 the generic
  // one. All are safe to show: the route never lets a raw error through.
  return {
    ok: false,
    alreadySent: false,
    message: body?.error?.message ?? "Something went wrong. Try calling 911.",
  };
}
