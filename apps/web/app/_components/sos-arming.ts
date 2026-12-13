// The contacts tile's rules, kept out of the dial so they can be unit tested
// in node, like _components/facilities-coachmark-state.ts. The component owns
// the React state, the timer and the requests; this owns what each tap means
// and what the dial says.
// Behavior: docs/specs/alerts/sos-button.md, docs/specs/alerts/sos-resolve.md
import { DeviceLocationError, type DeviceLocationFailure } from "./device-location";
import type { SosResult } from "./sos-request";

/**
 * One tile, six states. `idle` through `sending` send an SOS; `active` and
 * `resolving` mark the user safe again. `checking` is the moment after the
 * dial opens, while the server is being asked which of the two this is.
 */
export type SosTileState = "checking" | "idle" | "armed" | "sending" | "active" | "resolving";

// What a tap on the tile sets in motion, if anything.
export type SosTileAction = "none" | "send" | "resolve";

// How long an armed tile waits for the second tap before standing down. Long
// enough to tap twice deliberately, short enough that a pocket press has stood
// down before the phone is out.
export const ARM_TIMEOUT_MS = 4_000;

export const TILE_LABEL: Record<SosTileState, string> = {
  checking: "Checking…",
  idle: "Alert contacts",
  armed: "Tap again to send",
  sending: "Sending…",
  active: "Mark safe",
  resolving: "Marking…",
};

// Each spoken name starts with the words on the tile, so "tap Alert
// contacts" works with voice control (WCAG 2.5.3); the rest is the detail a
// screen reader adds.
export const TILE_ARIA: Record<SosTileState, string> = {
  checking: "Checking whether an SOS is already active",
  idle: "Alert contacts. Sends your emergency contacts an SOS; takes two taps.",
  armed: "Tap again to send your SOS to your emergency contacts",
  sending: "Sending your SOS to your emergency contacts",
  active: "Mark safe. Resolves your active SOS.",
  resolving: "Marking you safe",
};

// A state the tile cannot be tapped out of, because a request is in flight or
// has not answered yet.
export function tileBusy(state: SosTileState): boolean {
  return state === "checking" || state === "sending" || state === "resolving";
}

/**
 * What a tap does, given the state it finds. Sending takes two taps because it
 * reaches other people and cannot be recalled; resolving reaches nobody, so it
 * takes one. A tap landing mid-request does nothing, so one emergency cannot
 * start two requests.
 */
export function tapTile(state: SosTileState): { next: SosTileState; action: SosTileAction } {
  switch (state) {
    case "idle":
      return { next: "armed", action: "none" };
    case "armed":
      return { next: "sending", action: "send" };
    case "active":
      return { next: "resolving", action: "resolve" };
    default:
      return { next: state, action: "none" };
  }
}

// Why the browser would not give us a fix, said in terms the user can act on.
// Without coordinates there is no SOS to send, so each one points at 911.
const LOCATION_MESSAGE: Record<DeviceLocationFailure, string> = {
  denied: "SafeWatch needs your location to alert your contacts. Allow location access, or call 911.",
  unsupported: "This browser can't share your location. Call 911.",
  timeout: "Couldn't get your location in time. Try again, or call 911.",
  unavailable: "Your location isn't available right now. Try again, or call 911.",
};

export function locationMessage(error: unknown): string {
  return error instanceof DeviceLocationError
    ? LOCATION_MESSAGE[error.reason]
    : "Couldn't get your location. Call 911.";
}

// The one line the dial shows when a send settles.
export function sosOutcome(result: SosResult): string {
  if (!result.ok) return result.message;
  return `Alerted ${result.contactCount} ${result.contactCount === 1 ? "contact" : "contacts"}.`;
}

// And when a resolve settles. Said so the user knows what their contacts did
// and did not just receive.
export const RESOLVED_MESSAGE = "You're marked safe. Your contacts were not emailed again.";
