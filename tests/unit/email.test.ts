import { afterEach, describe, expect, it } from "vitest";
import { emailEnabled, emailHealth } from "../../packages/services/src/email";

// The email seam: docs/adr/0020-sos-email-provider.md
// readConfig() reads process.env at call time, so each case sets the pair it
// needs and afterEach puts the environment back.
const KEYS = ["SMTP_URL", "EMAIL_FROM"] as const;
const saved = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));

const URL_OK = "smtps://alerts%40example.com:app-password@smtp.example.com:465";
const FROM_OK = "SafeWatch <alerts@example.com>";

function setEnv(values: Partial<Record<(typeof KEYS)[number], string>>) {
  for (const key of KEYS) {
    const value = values[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

describe("the email seam", () => {
  afterEach(() => {
    for (const key of KEYS) {
      const value = saved[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it("is off when neither variable is set", () => {
    setEnv({});
    expect(emailEnabled()).toBe(false);
    expect(emailHealth()).toEqual({ source: "off", status: "ok" });
  });

  it("is off when the variables are set to empty strings", () => {
    // A `SMTP_URL=` line in .env is someone turning email off, not a
    // misconfiguration, so it must not report an error.
    setEnv({ SMTP_URL: "", EMAIL_FROM: "   " });
    expect(emailEnabled()).toBe(false);
    expect(emailHealth()).toEqual({ source: "off", status: "ok" });
  });

  it("is configured when both variables are set and valid", () => {
    setEnv({ SMTP_URL: URL_OK, EMAIL_FROM: FROM_OK });
    expect(emailEnabled()).toBe(true);
    expect(emailHealth()).toEqual({ source: "smtp", status: "configured" });
  });

  it("accepts a bare address as the sender, and an unauthenticated relay", () => {
    setEnv({ SMTP_URL: "smtp://localhost:1025", EMAIL_FROM: "alerts@example.com" });
    expect(emailEnabled()).toBe(true);
    expect(emailHealth()).toEqual({ source: "smtp", status: "configured" });
  });

  it("is an error when only SMTP_URL is set", () => {
    setEnv({ SMTP_URL: URL_OK });
    expect(emailEnabled()).toBe(false);
    expect(emailHealth()).toEqual({ source: "smtp", status: "error" });
  });

  it("is an error when only EMAIL_FROM is set", () => {
    setEnv({ EMAIL_FROM: FROM_OK });
    expect(emailEnabled()).toBe(false);
    expect(emailHealth()).toEqual({ source: "smtp", status: "error" });
  });

  it("is an error when SMTP_URL is not a URL", () => {
    setEnv({ SMTP_URL: "smtp.example.com:465", EMAIL_FROM: FROM_OK });
    expect(emailEnabled()).toBe(false);
    expect(emailHealth()).toEqual({ source: "smtp", status: "error" });
  });

  it("is an error when SMTP_URL is not an SMTP scheme", () => {
    setEnv({ SMTP_URL: "https://smtp.example.com", EMAIL_FROM: FROM_OK });
    expect(emailEnabled()).toBe(false);
    expect(emailHealth()).toEqual({ source: "smtp", status: "error" });
  });

  it("is an error when EMAIL_FROM is not an email address", () => {
    setEnv({ SMTP_URL: URL_OK, EMAIL_FROM: "SafeWatch alerts" });
    expect(emailEnabled()).toBe(false);
    expect(emailHealth()).toEqual({ source: "smtp", status: "error" });
  });
});
