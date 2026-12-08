/**
 * MICROPHONE LIFECYCLE
 * Independent of React, so the hold-to-record gesture can be unit tested
 * without a browser or a physical microphone.
 * Behavior: docs/specs/incidents/voice-report.md
 *
 * The invariants the tests pin, and the reason each exists:
 *  - Releasing while the permission prompt is still open must not record.
 *  - A cancelled gesture (pointer cancel, blur, hidden tab, unmount) discards
 *    the audio and closes the microphone.
 *  - Two presses never build two recorders.
 */

export type RecorderState = "idle" | "requesting" | "recording" | "finishing";

// Structural types rather than lib.dom's MediaRecorder: the unit test passes a
// fake, and a fake that satisfies these is the whole surface we depend on.
type RecorderTrack = { stop(): void };
export type AudioStream = { getTracks(): RecorderTrack[] };

export type AudioRecorder = {
  mimeType?: string;
  state: string;
  start(): void;
  stop(): void;
  ondataavailable: ((event: { data: Blob }) => void) | null;
  onstop: (() => void) | null;
  onerror: (() => void) | null;
};

export type AudioRecorderConstructor = {
  new (stream: AudioStream, options?: { mimeType: string }): AudioRecorder;
  isTypeSupported?(type: string): boolean;
};

type Session = {
  held: boolean;
  discard: boolean;
  stream: AudioStream | null;
  recorder: AudioRecorder | null;
  chunks: Blob[];
};

// Opus first where it exists, then Safari's mp4. The server must not rename
// one to the other: the container is what the transcriber reads.
const PREFERRED_TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"];

export function createRecorder({
  getStream,
  Recorder,
  onState,
  onAudio,
  onError,
}: {
  getStream: () => Promise<AudioStream>;
  Recorder: AudioRecorderConstructor;
  onState: (state: RecorderState) => void;
  onAudio: (audio: Blob) => void;
  onError: (message: string) => void;
}) {
  let current: Session | null = null;

  const clean = (session: Session) => session.stream?.getTracks().forEach((track) => track.stop());

  const reset = (session: Session) => {
    clean(session);
    if (current === session) {
      current = null;
      onState("idle");
    }
  };

  return {
    async start() {
      if (current) return;
      const session: Session = { held: true, discard: false, stream: null, recorder: null, chunks: [] };
      current = session;
      onState("requesting");

      try {
        session.stream = await getStream();
        // Released while the prompt was open: hand the microphone back and
        // record nothing.
        if (current !== session || !session.held) {
          reset(session);
          return;
        }

        const mimeType = PREFERRED_TYPES.find((type) => Recorder.isTypeSupported?.(type));
        const recorder = new Recorder(session.stream, mimeType ? { mimeType } : undefined);
        session.recorder = recorder;

        recorder.ondataavailable = (event) => {
          if (event.data.size) session.chunks.push(event.data);
        };

        recorder.onstop = () => {
          const audio = new Blob(session.chunks, {
            type: recorder.mimeType || session.chunks[0]?.type || "application/octet-stream",
          });
          const deliver = current === session && !session.discard && audio.size > 0;
          reset(session);
          if (deliver) onAudio(audio);
        };

        recorder.onerror = () => {
          session.discard = true;
          if (current === session) onError("Recording failed. Please try again.");
          if (recorder.state !== "inactive") recorder.stop();
          reset(session);
        };

        recorder.start();
        onState("recording");
      } catch (error) {
        const active = current === session && session.held;
        reset(session);
        if (active) {
          onError(
            (error as { name?: string } | null)?.name === "NotAllowedError"
              ? "Microphone access was denied. Allow it in your browser settings, then try again."
              : "Could not start the microphone. Check your device and try again."
          );
        }
      }
    },

    stop(discard = false) {
      const session = current;
      if (!session) return;
      session.held = false;
      session.discard ||= discard;

      if (session.recorder && session.recorder.state !== "inactive") {
        onState("finishing");
        session.recorder.stop();
        clean(session);
      } else if (!session.recorder) {
        // Still waiting on the permission prompt: start() sees held === false.
        current = null;
        onState("idle");
      }
    },

    dispose() {
      const session = current;
      current = null;
      if (!session) return;
      session.held = false;
      session.discard = true;
      if (session.recorder && session.recorder.state !== "inactive") session.recorder.stop();
      clean(session);
    },
  };
}
