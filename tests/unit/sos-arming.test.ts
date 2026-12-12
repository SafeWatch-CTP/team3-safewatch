import { describe, expect, it } from "vitest";
import { DeviceLocationError } from "../../apps/web/app/_components/device-location";
import {
  locationMessage,
  sosOutcome,
  tapContacts,
  TILE_LABEL,
} from "../../apps/web/app/_components/sos-arming";

// The contacts tile's rules: docs/specs/alerts/sos-button.md
describe("tapContacts", () => {
  it("arms on the first tap and sends nothing", () => {
    expect(tapContacts("idle")).toEqual({ next: "armed", send: false });
  });

  it("sends on the second tap", () => {
    expect(tapContacts("armed")).toEqual({ next: "sending", send: true });
  });

  it("ignores a tap that lands while a request is in flight", () => {
    expect(tapContacts("sending")).toEqual({ next: "sending", send: false });
  });

  it("never sends from a state the user has not armed", () => {
    expect(tapContacts("idle").send).toBe(false);
    expect(tapContacts("sending").send).toBe(false);
  });

  it("labels the armed tile as needing a second tap", () => {
    expect(TILE_LABEL.idle).toBe("Alert contacts");
    expect(TILE_LABEL.armed).toContain("again");
  });
});

describe("locationMessage", () => {
  it("tells a user who refused the prompt how to undo that", () => {
    expect(locationMessage(new DeviceLocationError("denied"))).toContain("Allow location access");
  });

  it("gives each failure its own sentence", () => {
    const reasons = ["denied", "unsupported", "unavailable", "timeout"] as const;
    const messages = reasons.map((reason) => locationMessage(new DeviceLocationError(reason)));

    expect(new Set(messages).size).toBe(reasons.length);
    expect(messages.every((message) => message.includes("911"))).toBe(true);
  });

  it("still says something actionable for an error it does not recognize", () => {
    expect(locationMessage(new Error("boom"))).toContain("911");
  });
});

describe("sosOutcome", () => {
  it("counts the contacts alerted, singular and plural", () => {
    expect(sosOutcome({ ok: true, contactCount: 1 })).toBe("Alerted 1 contact.");
    expect(sosOutcome({ ok: true, contactCount: 3 })).toBe("Alerted 3 contacts.");
  });

  it("shows a failure's own message", () => {
    expect(sosOutcome({ ok: false, alreadySent: false, message: "Add an emergency contact first." }))
      .toBe("Add an emergency contact first.");
  });

  it("reports the cooldown as the contacts having been reached", () => {
    expect(sosOutcome({ ok: false, alreadySent: true, message: "Your contacts were just alerted." }))
      .toContain("just alerted");
  });
});
