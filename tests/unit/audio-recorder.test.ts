import { describe, expect, it } from "vitest";
import {
  createRecorder,
  type AudioRecorder,
  type AudioRecorderConstructor,
  type AudioStream,
} from "../../apps/web/app/_components/audio-recorder";

// A fake microphone. Ported from the prototype's node:test suite, which the
// repo's vitest include pattern (tests/**/*.test.ts) would never have run.
function setup(getStream?: () => Promise<AudioStream>) {
  let stopped = 0;
  let constructions = 0;
  const audio: Blob[] = [];
  const errors: string[] = [];
  const states: string[] = [];
  const stream: AudioStream = { getTracks: () => [{ stop: () => void stopped++ }] };

  class Fake implements AudioRecorder {
    static isTypeSupported(type: string) {
      // Safari's container, so the test also covers picking the second choice.
      return type === "audio/mp4";
    }
    mimeType?: string;
    state = "inactive";
    ondataavailable: ((event: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    onerror: (() => void) | null = null;

    constructor(_stream: AudioStream, options?: { mimeType: string }) {
      constructions++;
      this.mimeType = options?.mimeType;
    }
    start() {
      this.state = "recording";
    }
    stop() {
      this.state = "inactive";
      queueMicrotask(() => {
        this.ondataavailable?.({ data: new Blob(["recording"], { type: this.mimeType }) });
        this.onstop?.();
      });
    }
  }

  const controller = createRecorder({
    getStream: getStream ?? (() => Promise.resolve(stream)),
    Recorder: Fake as unknown as AudioRecorderConstructor,
    onState: (state) => void states.push(state),
    onAudio: (blob) => void audio.push(blob),
    onError: (message) => void errors.push(message),
  });

  return {
    controller,
    stream,
    audio,
    errors,
    states,
    stopped: () => stopped,
    constructions: () => constructions,
  };
}

describe("createRecorder", () => {
  it("delivers one blob on release and closes the microphone", async () => {
    const f = setup();
    await f.controller.start();
    expect(f.states.at(-1)).toBe("recording");

    // Two stops, one blob: a release followed by a cleanup must not double up.
    f.controller.stop();
    f.controller.stop();
    await Promise.resolve();

    expect(f.audio).toHaveLength(1);
    expect(f.audio[0].type).toBe("audio/mp4");
    expect(f.stopped()).toBeGreaterThan(0);
    expect(f.states.at(-1)).toBe("idle");
  });

  it("records nothing when the hold ends before permission resolves", async () => {
    let allow: (stream: AudioStream) => void = () => {};
    const f = setup(() => new Promise((resolve) => (allow = resolve)));

    const pending = f.controller.start();
    f.controller.stop();
    allow(f.stream);
    await pending;

    expect(f.constructions()).toBe(0);
    expect(f.audio).toHaveLength(0);
    expect(f.stopped()).toBeGreaterThan(0);
  });

  it("discards the audio when the gesture is cancelled", async () => {
    const f = setup();
    await f.controller.start();
    f.controller.stop(true);
    await Promise.resolve();

    expect(f.audio).toHaveLength(0);
    expect(f.stopped()).toBeGreaterThan(0);
  });

  it("discards an in-flight recording on unmount", async () => {
    const f = setup();
    await f.controller.start();
    f.controller.dispose();
    await Promise.resolve();

    expect(f.audio).toHaveLength(0);
    expect(f.stopped()).toBeGreaterThan(0);
  });

  it("returns to idle with a useful message when permission is denied", async () => {
    const f = setup(() => Promise.reject({ name: "NotAllowedError" }));
    await f.controller.start();

    expect(f.errors).toHaveLength(1);
    expect(f.errors[0]).toMatch(/denied/);
    expect(f.states.at(-1)).toBe("idle");
  });

  it("never builds two recorders from two presses", async () => {
    const f = setup();
    await Promise.all([f.controller.start(), f.controller.start()]);

    expect(f.constructions()).toBe(1);
    f.controller.dispose();
    await Promise.resolve();
  });
});
