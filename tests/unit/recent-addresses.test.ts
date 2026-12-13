import { describe, expect, it } from "vitest";
import {
  labelForPoint,
  loadRecentAddresses,
  rememberAddress,
  type AddressStorage,
  type RecentAddress,
} from "../../apps/web/app/_components/recent-addresses";

function memoryStorage(): AddressStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
}

function address(label: string, latitude = 40.7, longitude = -73.9): RecentAddress {
  return { label, latitude, longitude, source: "photon" };
}

const USER = "user-a";

describe("recent addresses", () => {
  it("lists saved addresses newest first and keeps only the last 3", () => {
    const storage = memoryStorage();
    for (const label of ["first", "second", "third", "fourth"]) {
      rememberAddress(storage, USER, address(label));
    }

    expect(loadRecentAddresses(storage, USER).map((recent) => recent.label)).toEqual([
      "fourth",
      "third",
      "second",
    ]);
  });

  it("moves a repeated address to the top instead of listing it twice", () => {
    const storage = memoryStorage();
    rememberAddress(storage, USER, address("home"));
    rememberAddress(storage, USER, address("work"));

    const list = rememberAddress(storage, USER, address("home", 40.71, -73.91));

    expect(list.map((recent) => recent.label)).toEqual(["home", "work"]);
    expect(list[0]).toMatchObject({ latitude: 40.71, longitude: -73.91 });
    expect(loadRecentAddresses(storage, USER)).toEqual(list);
  });

  it("keeps each user's list apart", () => {
    const storage = memoryStorage();
    rememberAddress(storage, "user-a", address("a's home"));

    expect(loadRecentAddresses(storage, "user-b")).toEqual([]);
    expect(loadRecentAddresses(storage, "user-a").map((recent) => recent.label)).toEqual(["a's home"]);
  });

  it("ignores malformed JSON and anything that isn't a list", () => {
    const storage = memoryStorage();
    storage.data.set(`safewatch:recent-addresses:${USER}`, "{not json");
    expect(loadRecentAddresses(storage, USER)).toEqual([]);

    storage.data.set(`safewatch:recent-addresses:${USER}`, JSON.stringify({ label: "x" }));
    expect(loadRecentAddresses(storage, USER)).toEqual([]);
  });

  it("drops invalid entries and keeps the valid ones", () => {
    const storage = memoryStorage();
    storage.data.set(
      `safewatch:recent-addresses:${USER}`,
      JSON.stringify([
        { label: "too far north", latitude: 90, longitude: 0, source: "photon" },
        { label: "", latitude: 40, longitude: -74, source: "photon" },
        { label: "string coordinates", latitude: "40", longitude: -74, source: "photon" },
        { label: "unknown source", latitude: 40, longitude: -74, source: "google" },
        null,
        address("valid"),
      ])
    );

    expect(loadRecentAddresses(storage, USER)).toEqual([address("valid")]);
  });

  it("works without storage, and when writing throws", () => {
    expect(loadRecentAddresses(null, USER)).toEqual([]);
    expect(rememberAddress(null, USER, address("home"))).toEqual([address("home")]);

    const full: AddressStorage = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException("quota exceeded", "QuotaExceededError");
      },
    };
    expect(rememberAddress(full, USER, address("home"))).toEqual([address("home")]);
  });
});

describe("labelForPoint", () => {
  const recent = [address("350 5th Ave", 40.748817, -73.985428), address("1 Main St", 40.7, -73.9)];

  it("names the saved point when Redis returns it slightly rounded", () => {
    expect(labelForPoint(recent, { latitude: 40.74881745, longitude: -73.98542881 })).toBe("350 5th Ave");
  });

  it("has no name for a point no recent address is near", () => {
    // About 30m north of the first address: a different building.
    expect(labelForPoint(recent, { latitude: 40.74909, longitude: -73.985428 })).toBeNull();
    expect(labelForPoint([], { latitude: 40.7, longitude: -73.9 })).toBeNull();
  });
});
