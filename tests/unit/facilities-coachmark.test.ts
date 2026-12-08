import { describe, expect, it } from "vitest";
import {
  markCoachmarkSeen,
  shouldOpenCoachmark,
  type SessionStorageLike,
} from "../../apps/web/app/_components/facilities-coachmark-state";

// docs/specs/incidents/facilities-coachmark.md

function fakeStorage(initial: Record<string, string> = {}): SessionStorageLike {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
}

const throwingStorage: SessionStorageLike = {
  getItem: () => {
    throw new Error("storage is blocked");
  },
  setItem: () => {
    throw new Error("storage is blocked");
  },
};

describe("the facilities coachmark's once-per-session rule", () => {
  it("opens on the first view of a session", () => {
    expect(shouldOpenCoachmark(fakeStorage())).toBe(true);
  });

  it("stays shut once it has been dismissed", () => {
    const storage = fakeStorage();
    markCoachmarkSeen(storage);

    expect(shouldOpenCoachmark(storage)).toBe(false);
  });

  it("opens again for a session that never saw it", () => {
    const dismissed = fakeStorage();
    markCoachmarkSeen(dismissed);

    expect(shouldOpenCoachmark(fakeStorage())).toBe(true);
  });

  it("ignores a value it did not write", () => {
    expect(
      shouldOpenCoachmark(fakeStorage({ "safewatch:facilities-coachmark-seen": "maybe" }))
    ).toBe(true);
  });

  it("opens when there is no storage at all", () => {
    expect(shouldOpenCoachmark(null)).toBe(true);
    expect(() => markCoachmarkSeen(null)).not.toThrow();
  });

  it("opens, and does not throw, when storage access throws", () => {
    expect(shouldOpenCoachmark(throwingStorage)).toBe(true);
    expect(() => markCoachmarkSeen(throwingStorage)).not.toThrow();
  });
});
