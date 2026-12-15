/**
 * Who owns the microphone, and what a press or a release on the disc means.
 * Behavior: docs/specs/incidents/voice-report.md
 *
 * A hold records from press to release. A press shorter than TAP_MS is a tap
 * instead: it latches the recording on, and the next press stops it. Screen
 * readers and switch access deliver a double-tap or a select as exactly such
 * a tap, so for them latching is the only way the disc can record.
 *
 * A plain module, like audio-recorder.ts, so the rules are unit tested
 * without a DOM.
 */

export const TAP_MS = 350;

/** A pointer id, or the key being held. */
export type GestureOwner = number | string;

export type Gesture =
  | { kind: "none" }
  | { kind: "holding"; owner: GestureOwner; since: number }
  | { kind: "latched" };

export const NO_GESTURE: Gesture = { kind: "none" };

export function press(
  gesture: Gesture,
  owner: GestureOwner,
  now: number,
  recorderIdle: boolean
): { next: Gesture; action: "start" | "stop" | "ignore" } {
  // The tap that ends a latched recording.
  if (gesture.kind === "latched") return { next: NO_GESTURE, action: "stop" };
  // A second finger or key while one is held, or a recorder still finishing.
  if (gesture.kind === "holding" || !recorderIdle) return { next: gesture, action: "ignore" };
  return { next: { kind: "holding", owner, since: now }, action: "start" };
}

export function release(
  gesture: Gesture,
  owner: GestureOwner,
  now: number,
  discard = false
): { next: Gesture; action: "stop" | "discard" | "latch" | "ignore" } {
  // Only the press that started the hold can end it. That includes the
  // release of the tap that stops a latched recording: by then the gesture
  // is already none, so that release is ignored.
  if (gesture.kind !== "holding" || gesture.owner !== owner) return { next: gesture, action: "ignore" };
  if (discard) return { next: NO_GESTURE, action: "discard" };
  if (now - gesture.since < TAP_MS) return { next: { kind: "latched" }, action: "latch" };
  return { next: NO_GESTURE, action: "stop" };
}
