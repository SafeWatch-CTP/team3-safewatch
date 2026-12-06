import type { GeocodeMatch } from "@project/services";

export type AddressMatch = GeocodeMatch;

export type FindResult = { ok: true; match: AddressMatch } | { ok: false; message: string };

export const FIND_TIMEOUT_MS = 10_000;

function isAddressMatch(value: unknown): value is AddressMatch {
  if (typeof value !== "object" || value === null) return false;
  const body = value as Record<string, unknown>;
  return (
    (body.source === "sample" || body.source === "nominatim") &&
    typeof body.label === "string" &&
    typeof body.latitude === "number" &&
    Number.isFinite(body.latitude) &&
    typeof body.longitude === "number" &&
    Number.isFinite(body.longitude)
  );
}

// Every outcome, including a lookup that never answers, resolves to a
// FindResult, so the address form can't be left finding forever.
export async function findAddress(address: string, timeoutMs = FIND_TIMEOUT_MS): Promise<FindResult> {
  let response: Response;
  try {
    response = await fetch(`/api/v1/geocode?${new URLSearchParams({ q: address })}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      return { ok: false, message: "Address lookup took too long. Try again, or tap the map instead." };
    }
    return { ok: false, message: "Couldn't reach the server. Check your connection and try again." };
  }

  const body = await response.json().catch(() => null);
  if (response.ok && isAddressMatch(body)) {
    return {
      ok: true,
      match: { source: body.source, label: body.label, latitude: body.latitude, longitude: body.longitude },
    };
  }
  return {
    ok: false,
    message: body?.error?.message ?? "Address lookup failed. Try again, or tap the map instead.",
  };
}
