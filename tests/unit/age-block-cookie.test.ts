// The browser mark an under-13 answer sets, and the landing-page notice that
// stands in for sign-in while it lasts. docs/specs/auth/github-oauth.md
import { describe, expect, it } from "vitest";
import { ageBlockCookie } from "../../packages/auth/src/age-block";
import { AGE_BLOCK_NOTICE } from "../../apps/web/app/_components/auth-error-notice";

describe("ageBlockCookie", () => {
  it("lasts 24 hours, is unreadable from scripts, and is sent site-wide", () => {
    const cookie = ageBlockCookie(false);
    expect(cookie.split("; ")).toEqual([
      "safewatch-age-block=1",
      "Path=/",
      "Max-Age=86400",
      "HttpOnly",
      "SameSite=Lax",
    ]);
  });

  it("is Secure when the app is served over https", () => {
    expect(ageBlockCookie(true).split("; ")).toContain("Secure");
    expect(ageBlockCookie(false).split("; ")).not.toContain("Secure");
  });
});

describe("AGE_BLOCK_NOTICE", () => {
  it("names no age", () => {
    expect(AGE_BLOCK_NOTICE).not.toMatch(/\d|\bage\b|old enough/i);
  });
});
