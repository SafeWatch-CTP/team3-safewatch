// docs/specs/incidents/voice-report.md
import { describe, expect, it } from "vitest";
import { NO_GESTURE, TAP_MS, press, release, type Gesture } from "../../apps/web/app/_components/voice-gesture";

describe("holding the disc", () => {
  it("records from press to release", () => {
    const down = press(NO_GESTURE, 1, 0, true);
    expect(down.action).toBe("start");
    const up = release(down.next, 1, TAP_MS + 2000);
    expect(up).toEqual({ next: NO_GESTURE, action: "stop" });
  });

  it("ignores a release from a pointer that didn't start the hold", () => {
    const down = press(NO_GESTURE, 1, 0, true);
    expect(release(down.next, 2, 5000).action).toBe("ignore");
  });

  it("ignores a second press while one is held, and any press while the recorder is busy", () => {
    const held = press(NO_GESTURE, 1, 0, true).next;
    expect(press(held, " ", 100, true).action).toBe("ignore");
    expect(press(NO_GESTURE, 1, 0, false).action).toBe("ignore");
  });

  it("discards when the hold is cut off rather than released", () => {
    const held = press(NO_GESTURE, 1, 0, true).next;
    expect(release(held, 1, 5000, true)).toEqual({ next: NO_GESTURE, action: "discard" });
  });
});

describe("tapping the disc (screen readers and switch access)", () => {
  it("latches a short press on instead of stopping it", () => {
    const down = press(NO_GESTURE, "Enter", 0, true);
    const up = release(down.next, "Enter", TAP_MS - 1);
    expect(up).toEqual({ next: { kind: "latched" }, action: "latch" });
  });

  it("stops a latched recording on the next press, and ignores that press's release", () => {
    const latched: Gesture = { kind: "latched" };
    const down = press(latched, 7, 9000, false);
    expect(down).toEqual({ next: NO_GESTURE, action: "stop" });
    expect(release(down.next, 7, 9050).action).toBe("ignore");
  });

  it("treats a press of exactly TAP_MS as a hold", () => {
    const held = press(NO_GESTURE, 1, 0, true).next;
    expect(release(held, 1, TAP_MS).action).toBe("stop");
  });

  it("never latches a press that was cut off", () => {
    const held = press(NO_GESTURE, 1, 0, true).next;
    expect(release(held, 1, 10, true).action).toBe("discard");
  });
});
