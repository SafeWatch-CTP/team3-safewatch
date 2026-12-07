import type { GeocodeResult, GeocodeSource } from "@project/services";
import type { Coordinates } from "./device-location";

export type AddressResult = GeocodeResult;

export type FindResult =
  | { ok: true; source: GeocodeSource; results: AddressResult[] }
  // Cancelled by the caller (the user typed past it): show nothing.
  | { ok: false; cancelled: true }
  | { ok: false; cancelled: false; message: string };

export const FIND_TIMEOUT_MS = 10_000;

function isResult(value: unknown): value is AddressResult {
  if (typeof value !== "object" || value === null) return false;
  const result = value as Record<string, unknown>;
  return (
    typeof result.label === "string" &&
    typeof result.latitude === "number" &&
    Number.isFinite(result.latitude) &&
    typeof result.longitude === "number" &&
    Number.isFinite(result.longitude)
  );
}

function isResponse(value: unknown): value is { source: GeocodeSource; results: AddressResult[] } {
  if (typeof value !== "object" || value === null) return false;
  const body = value as Record<string, unknown>;
  return (
    (body.source === "sample" || body.source === "photon") &&
    Array.isArray(body.results) &&
    body.results.every(isResult)
  );
}

// Every outcome, including a lookup that never answers, resolves to a
// FindResult, so the address field can't be left searching forever.
export async function findAddresses(
  query: string,
  near: Coordinates | null,
  signal?: AbortSignal,
  timeoutMs = FIND_TIMEOUT_MS
): Promise<FindResult> {
  const params = new URLSearchParams({ q: query });
  if (near) {
    params.set("lat", String(near.latitude));
    params.set("lon", String(near.longitude));
  }
  const timeout = AbortSignal.timeout(timeoutMs);

  let response: Response;
  try {
    response = await fetch(`/api/v1/geocode?${params}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch {
    if (signal?.aborted) return { ok: false, cancelled: true };
    if (timeout.aborted) {
      return {
        ok: false,
        cancelled: false,
        message: "Address lookup took too long. Try again, or tap the map instead.",
      };
    }
    return {
      ok: false,
      cancelled: false,
      message: "Couldn't reach the server. Check your connection and try again.",
    };
  }

  const body = await response.json().catch(() => null);
  if (signal?.aborted) return { ok: false, cancelled: true };
  if (response.ok && isResponse(body)) {
    return {
      ok: true,
      source: body.source,
      results: body.results.map(({ label, latitude, longitude }) => ({ label, latitude, longitude })),
    };
  }
  return {
    ok: false,
    cancelled: false,
    message: body?.error?.message ?? "Address lookup failed. Try again, or tap the map instead.",
  };
}
