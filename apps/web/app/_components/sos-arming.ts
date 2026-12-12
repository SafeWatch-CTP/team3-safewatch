// The contacts tile's rules, kept out of the dial so they can be unit tested
// in node, like _components/facilities-coachmark-state.ts. The component owns
// the React state and the timer; this owns what each tap means and what the
// dial says. Behavior: docs/specs/alerts/sos-button.md
import { DeviceLocationError, type DeviceLocationFailure } from "./device-location";
import type { SosResult } from "./sos-request";

export type SosTileState = "idle" | "armed" | "sending";

// How long an armed tile waits for the second tap before standing down. Long
// enough to tap twice deliberately, short enough that a pocket press has stood
// down before the phone is out.
export const ARM_TIMEOUT_MS = 4_000;

export const TILE_LABEL: Record<SosTileState, string> = {
  idle: "Alert contacts",
  armed: "Tap again to send",
  sending: "Sending…",
};

export const TILE_ARIA: Record<SosTileState, string> = {
  idle: "Alert my emergency contacts. Takes two taps.",
  armed: "Tap again to alert your emergency contacts",
  sending: "Alerting your emergency contacts",
};

/**
 * What a tap on the contacts tile does, given the state it finds. A tap only
 * sends from `armed`: the first one arms, and a tap landing mid-request is
 * ignored so one emergency cannot start two requests.
 */
export function tapContacts(state: SosTileState): { next: SosTileState; send: boolean } {
  if (state === "idle") return { next: "armed", send: false };
  if (state === "armed") return { next: "sending", send: true };
  return { next: "sending", send: false };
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

// The one line the dial shows when a request settles. A cooldown rejection is
// reported as reassurance, because the contacts really were reached.
export function sosOutcome(result: SosResult): string {
  if (!result.ok) return result.message;
  return `Alerted ${result.contactCount} ${result.contactCount === 1 ? "contact" : "contacts"}.`;
}
