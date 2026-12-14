// The last few addresses a user saved, kept in this browser only and keyed by
// user so two accounts on one browser stay apart. Never sent to the server.
// Behavior: docs/specs/location/user-location.md (Recent addresses).
import type { GeocodeSource } from "@project/services";
import { updateLocationSchema } from "@project/domain/src/zod_schemas/location";

export type RecentAddress = {
  label: string;
  latitude: number;
  longitude: number;
  source: GeocodeSource;
};

export const MAX_RECENT_ADDRESSES = 3;
const MAX_LABEL_LENGTH = 500;

// The subset of Storage used here, so tests can pass a fake.
export type AddressStorage = Pick<Storage, "getItem" | "setItem">;

function storageKey(userId: string) {
  return `safewatch:recent-addresses:${userId}`;
}

// localStorage can throw on access (blocked storage, some private modes).
export function browserStorage(): AddressStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

// Anything in storage may have been edited by hand or written by an older
// version, so every entry is checked before it reaches the UI.
function toRecentAddress(value: unknown): RecentAddress | null {
  if (typeof value !== "object" || value === null) return null;
  const { label, latitude, longitude, source } = value as Record<string, unknown>;
  if (typeof label !== "string" || label.trim() === "" || label.length > MAX_LABEL_LENGTH) return null;
  if (source !== "sample" && source !== "photon") return null;
  const coordinates = updateLocationSchema.safeParse({ latitude, longitude });
  if (!coordinates.success) return null;
  return { label, ...coordinates.data, source };
}

export function loadRecentAddresses(storage: AddressStorage | null, userId: string): RecentAddress[] {
  try {
    const raw = storage?.getItem(storageKey(userId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(toRecentAddress)
      .filter((address): address is RecentAddress => address !== null)
      .slice(0, MAX_RECENT_ADDRESSES);
  } catch {
    return [];
  }
}

// Puts the address first, drops an older copy with the same label, keeps
// the newest 3, and returns the new list. A failed write still returns it, so
// this session shows the address even if the next one won't.
export function rememberAddress(
  storage: AddressStorage | null,
  userId: string,
  address: RecentAddress
): RecentAddress[] {
  const next = [
    address,
    ...loadRecentAddresses(storage, userId).filter((recent) => recent.label !== address.label),
  ].slice(0, MAX_RECENT_ADDRESSES);
  try {
    storage?.setItem(storageKey(userId), JSON.stringify(next));
  } catch {
    // Full or blocked storage: the list just isn't kept.
  }
  return next;
}

// The server keeps only coordinates, and Redis hands them back a little off
// what was saved (GEOPOS rounds to its geohash). 0.0001° is about 11m: close
// enough to be the same address, too far to mix up two buildings on a block.
const SAME_PLACE_DEGREES = 0.0001;

// The label of the recent address the saved point came from, if this browser
// remembers one. A device or coordinate save has none.
export function labelForPoint(
  recent: RecentAddress[],
  point: { latitude: number; longitude: number },
): string | null {
  const match = recent.find(
    (address) =>
      Math.abs(address.latitude - point.latitude) <= SAME_PLACE_DEGREES &&
      Math.abs(address.longitude - point.longitude) <= SAME_PLACE_DEGREES,
  );
  return match?.label ?? null;
}
