import { describe, expect, it } from "vitest";
import { DeviceLocationError } from "../../apps/web/app/_components/device-location";
import {
  locationMessage,
  RESOLVED_MESSAGE,
  sosOutcome,
  tapTile,
  tileBusy,
  TILE_ARIA,
  TILE_LABEL,
  type SosTileState,
} from "../../apps/web/app/_components/sos-arming";

// The tile's rules: docs/specs/alerts/sos-button.md and sos-resolve.md
describe("tapTile", () => {
  it("arms on the first tap and sends nothing", () => {
    expect(tapTile("idle")).toEqual({ next: "armed", action: "none" });
  });

  it("sends on the second tap", () => {
    expect(tapTile("armed")).toEqual({ next: "sending", action: "send" });
  });

  it("resolves an active SOS in one tap, because resolving reaches nobody", () => {
    expect(tapTile("active")).toEqual({ next: "resolving", action: "resolve" });
  });

  it("does nothing while a request is in flight or the lookup is out", () => {
    for (const state of ["checking", "sending", "resolving"] as const) {
      expect(tapTile(state)).toEqual({ next: state, action: "none" });
    }
  });

  it("only ever sends from the armed state", () => {
    const states: SosTileState[] = ["checking", "idle", "armed", "sending", "active", "resolving"];
    const senders = states.filter((state) => tapTile(state).action === "send");

    expect(senders).toEqual(["armed"]);
  });

  it("only ever resolves from the active state", () => {
    const states: SosTileState[] = ["checking", "idle", "armed", "sending", "active", "resolving"];
    const resolvers = states.filter((state) => tapTile(state).action === "resolve");

    expect(resolvers).toEqual(["active"]);
  });
});

describe("tileBusy", () => {
  it("locks the tile exactly while something is pending", () => {
    const states: SosTileState[] = ["checking", "idle", "armed", "sending", "active", "resolving"];

    expect(states.filter(tileBusy)).toEqual(["checking", "sending", "resolving"]);
  });
});

describe("the tile's words", () => {
  it("names both of the actions it offers", () => {
    expect(TILE_LABEL.idle).toBe("Alert contacts");
    expect(TILE_LABEL.armed).toContain("again");
    expect(TILE_LABEL.active).toBe("Mark safe");
  });

  it("gives every state a label and a screen-reader line", () => {
    const states: SosTileState[] = ["checking", "idle", "armed", "sending", "active", "resolving"];

    for (const state of states) {
      expect(TILE_LABEL[state]).toBeTruthy();
      expect(TILE_ARIA[state]).toBeTruthy();
    }
  });

  it("starts every screen-reader line with the words on the tile, so voice control can name it", () => {
    const states: SosTileState[] = ["checking", "idle", "armed", "sending", "active", "resolving"];

    for (const state of states) {
      const visible = TILE_LABEL[state].replace(/…$/, "").toLowerCase();
      expect(TILE_ARIA[state].toLowerCase().startsWith(visible), `${state}: "${TILE_ARIA[state]}"`).toBe(true);
    }
  });

  it("says what resolving did and did not do to the contacts", () => {
    expect(RESOLVED_MESSAGE).toContain("marked safe");
    expect(RESOLVED_MESSAGE).toContain("not emailed again");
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
    expect(sosOutcome({ ok: true, alertId: "a1", contactCount: 1 })).toBe("Alerted 1 contact.");
    expect(sosOutcome({ ok: true, alertId: "a1", contactCount: 3 })).toBe("Alerted 3 contacts.");
  });

  it("shows a failure's own message", () => {
    expect(
      sosOutcome({ ok: false, alreadyActive: false, message: "Add an emergency contact first." })
    ).toBe("Add an emergency contact first.");
  });
});
