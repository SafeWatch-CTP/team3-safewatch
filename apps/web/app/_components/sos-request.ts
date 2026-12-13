// The browser's one call to POST /api/v1/alerts. Kept out of the dial so it
// can be unit tested with a stubbed fetch, like _components/report-request.ts.
// Behavior: docs/specs/alerts/sos-button.md
import type { Coordinates } from "./device-location";

// `alreadyActive` means the user has an unresolved SOS, so the dial offers to
// mark them safe instead of reporting a failure.
// docs/specs/alerts/sos-resolve.md
export type SosResult =
  | { ok: true; alertId: string; contactCount: number }
  | { ok: false; alreadyActive: boolean; message: string };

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
      return { ok: false, alreadyActive: false, message: "The server took too long to answer. Try calling 911." };
    }
    return {
      ok: false,
      alreadyActive: false,
      message: "Couldn't reach the server. Check your connection, or call 911.",
    };
  }

  const body = await response.json().catch(() => null);

  if (response.ok && typeof body?.id === "string") {
    // One AlertLog row per contact the SOS was recorded for.
    return {
      ok: true,
      alertId: body.id,
      contactCount: Array.isArray(body?.logs) ? body.logs.length : 0,
    };
  }

  if (body?.error?.code === "SOS_ALREADY_ACTIVE") {
    return { ok: false, alreadyActive: true, message: "An SOS is already active." };
  }

  if (body?.error?.code === "NO_EMERGENCY_CONTACTS") {
    return { ok: false, alreadyActive: false, message: "Add an emergency contact first, then try again." };
  }

  // 400 carries the first zod issue, 401 the sign-in line, 500 the generic
  // one. All are safe to show: the route never lets a raw error through.
  return {
    ok: false,
    alreadyActive: false,
    message: body?.error?.message ?? "Something went wrong. Try calling 911.",
  };
}

export type ActiveSos = { id: string; body: string; createdAt: string };

/**
 * The dial's question on open: does this user have an SOS nobody resolved?
 * Any failure, a signed-out session included, answers null. The tile then
 * offers to send, and the route's own 409 still holds the one-at-a-time rule.
 * docs/specs/alerts/sos-resolve.md
 */
export async function getActiveSos(timeoutMs = SOS_TIMEOUT_MS): Promise<ActiveSos | null> {
  try {
    const response = await fetch("/api/v1/alerts/active", {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return null;

    const body = await response.json().catch(() => null);
    return typeof body?.alert?.id === "string" ? body.alert : null;
  } catch {
    return null;
  }
}

export type ResolveResult = { ok: true } | { ok: false; message: string };

// Marking yourself safe. A 404 means the SOS is not this user's or is gone;
// either way there is nothing left to resolve, so the dial says so plainly.
export async function resolveSos(
  alertId: string,
  timeoutMs = SOS_TIMEOUT_MS
): Promise<ResolveResult> {
  let response: Response;
  try {
    response = await fetch(`/api/v1/alerts/${encodeURIComponent(alertId)}/resolve`, {
      method: "PUT",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      return { ok: false, message: "The server took too long to answer. Try again." };
    }
    return { ok: false, message: "Couldn't reach the server. Check your connection and try again." };
  }

  if (response.ok) return { ok: true };

  const body = await response.json().catch(() => null);
  return { ok: false, message: body?.error?.message ?? "Couldn't mark you safe. Try again." };
}
