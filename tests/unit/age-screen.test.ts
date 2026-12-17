// The date-of-birth question's rules: who counts as under 13, and which dates
// the profile schema refuses. docs/specs/auth/github-oauth.md
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CompleteUserProfileSchema,
  isUnderMinimumAge,
} from "../../packages/domain/src/zod_schemas/users";

const NOON = new Date("2026-12-16T12:00:00Z");

describe("isUnderMinimumAge", () => {
  it("counts the thirteenth birthday as 13", () => {
    expect(isUnderMinimumAge("2013-12-16", NOON)).toBe(false);
  });

  it("is under 13 the day before the thirteenth birthday", () => {
    expect(isUnderMinimumAge("2013-12-17", NOON)).toBe(true);
  });

  it("counts on the server's UTC date, not a local one", () => {
    // 23:30 in New York on the 16th is already the 17th in UTC.
    expect(isUnderMinimumAge("2013-12-17", new Date("2026-12-17T04:30:00Z"))).toBe(false);
    expect(isUnderMinimumAge("2013-12-17", new Date("2026-12-16T23:59:59Z"))).toBe(true);
  });

  it("reaches 13 on 1 March for a 29 February birthday in a non-leap year", () => {
    expect(isUnderMinimumAge("2012-02-29", new Date("2025-02-28T12:00:00Z"))).toBe(true);
    expect(isUnderMinimumAge("2012-02-29", new Date("2025-03-01T00:00:00Z"))).toBe(false);
  });

  it("treats an adult as not under 13", () => {
    expect(isUnderMinimumAge("1990-06-01", NOON)).toBe(false);
  });
});

describe("CompleteUserProfileSchema birthDate", () => {
  const profile = (birthDate: unknown) =>
    CompleteUserProfileSchema.safeParse({ name: "A", phoneNumber: "+15550000003", birthDate });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOON);
  });
  afterEach(() => vi.useRealTimers());

  it.each(["2026-12-16", "1900-01-01", "2013-12-17"])("accepts %s", (date) => {
    expect(profile(date).success).toBe(true);
  });

  const RANGE = "Enter a date between 1 January 1900 and today.";

  it.each([
    ["tomorrow", "2026-12-17", RANGE],
    ["before 1900", "1899-12-31", RANGE],
    ["an impossible date", "2013-02-30", RANGE],
    ["another format", "12/16/2013", RANGE],
    ["a number", 20131216, RANGE],
    ["empty", "", "Date of birth is required"],
    ["missing", undefined, "Date of birth is required"],
  ])("refuses %s, saying what to fix", (_label, date, message) => {
    const result = profile(date);
    expect(result.success).toBe(false);
    // The only message on the field, so the form and the API show the same one.
    const onBirthDate = result.error?.issues.filter((issue) => issue.path[0] === "birthDate") ?? [];
    expect([...new Set(onBirthDate.map((issue) => issue.message))]).toEqual([message]);
  });

  it("names no age in any message", () => {
    for (const date of ["2026-12-17", "1899-12-31", undefined]) {
      const message = profile(date).error?.issues[0]?.message ?? "";
      expect(message).not.toMatch(/\b13\b|\bage\b|old enough/i);
    }
  });
});
