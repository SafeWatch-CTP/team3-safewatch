"use client";

/**
 * THE VOICE NOTE BUTTON
 * A tap opens the recording screen; the microphone disc on that screen is
 * what records: held with a pointer or with Space or Enter, or tapped once
 * to start and again to stop (voice-gesture.ts).
 * Behavior: docs/specs/incidents/voice-report.md
 */

import { useEffect, useRef, useState } from "react";
import {
  createRecorder,
  type AudioRecorderConstructor,
  type RecorderState,
} from "./audio-recorder";
import { VoiceRecordingScreen } from "./voice-recording-screen";
import { NO_GESTURE, press, release, type Gesture, type GestureOwner } from "./voice-gesture";

function Mic({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="9" y="2" width="6" height="12" rx="3" fill="currentColor" stroke="none" />
      <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3" />
    </svg>
  );
}

export function VoiceNoteButton({
  disabled = false,
  onAudioReady,
  onError,
}: {
  disabled?: boolean;
  onAudioReady: (audio: Blob) => void;
  onError?: (message: string) => void;
}) {
  const [screenOpen, setScreenOpen] = useState(false);
  const [status, setStatus] = useState<RecorderState>("idle");
  const [seconds, setSeconds] = useState(0);
  const controller = useRef<ReturnType<typeof createRecorder> | null>(null);

  // Which gesture owns the microphone: a pointer or key being held, or a
  // tap that latched the recording on. `latched` mirrors the latter for the
  // screen, which says "Tap to stop" instead of "Release to stop".
  const gesture = useRef<Gesture>(NO_GESTURE);
  const [latched, setLatched] = useState(false);
  const state = useRef<RecorderState>("idle");
  // Set on a release, so the screen closes once the recorder has finished
  // rather than the instant the finger comes up.
  const closeWhenIdle = useRef(false);

  const callbacks = useRef({ onAudioReady, onError });
  callbacks.current = { onAudioReady, onError };

  function setGesture(next: Gesture) {
    gesture.current = next;
    setLatched(next.kind === "latched");
  }

  function stopRecording(discard: boolean) {
    closeWhenIdle.current = true;
    controller.current?.stop(discard);
  }

  function endHold(key: GestureOwner, discard = false) {
    const { next, action } = release(gesture.current, key, Date.now(), discard);
    setGesture(next);
    if (action === "stop" || action === "discard") stopRecording(action === "discard");
  }

  function cancel() {
    setGesture(NO_GESTURE);
    closeWhenIdle.current = false;
    controller.current?.stop(true);
    setScreenOpen(false);
  }

  useEffect(() => {
    controller.current = createRecorder({
      getStream: () => {
        if (
          !window.isSecureContext ||
          !navigator.mediaDevices?.getUserMedia ||
          !("MediaRecorder" in window)
        ) {
          throw new Error("Recording requires HTTPS and a supported browser.");
        }
        return navigator.mediaDevices.getUserMedia({ audio: true });
      },
      // Cast because lib.dom types the handlers with `this` and BlobEvent;
      // AudioRecorder is the subset both the real recorder and the test fake
      // satisfy, and the recorder only ever touches that subset.
      Recorder: window.MediaRecorder as unknown as AudioRecorderConstructor,
      onState: (next) => {
        state.current = next;
        if (next === "idle") {
          gesture.current = NO_GESTURE;
          setLatched(false);
          if (closeWhenIdle.current) {
            closeWhenIdle.current = false;
            setScreenOpen(false);
          }
        }
        setStatus(next);
      },
      // Only a real recording reaches here: the recorder drops a discarded or
      // empty one, so nothing downstream reports a capture that did not happen.
      onAudio: (audio) => callbacks.current.onAudioReady(audio),
      onError: (message) => {
        closeWhenIdle.current = false;
        setScreenOpen(false);
        callbacks.current.onError?.(message);
      },
    });

    const abandon = () => {
      gesture.current = NO_GESTURE;
      setLatched(false);
      closeWhenIdle.current = false;
      controller.current?.stop(true);
      setScreenOpen(false);
    };
    const visibility = () => {
      if (document.hidden) abandon();
    };
    // On the document, not the disc: a key can come up after focus has moved.
    const keyUp = (event: KeyboardEvent) => {
      const held = gesture.current;
      if (held.kind === "holding" && held.owner === event.key) {
        event.preventDefault();
        endHold(event.key);
      }
    };

    window.addEventListener("blur", abandon);
    document.addEventListener("visibilitychange", visibility);
    document.addEventListener("keyup", keyUp);
    return () => {
      window.removeEventListener("blur", abandon);
      document.removeEventListener("visibilitychange", visibility);
      document.removeEventListener("keyup", keyUp);
      controller.current?.dispose();
    };
  }, []);

  useEffect(() => {
    if (status !== "recording") return;
    setSeconds(0);
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 200);
    return () => clearInterval(timer);
  }, [status]);

  function startHold(key: GestureOwner) {
    // The screen stays on view while it slides out; a press then must not
    // start a recording that the closed screen could no longer stop.
    if (disabled || !screenOpen) return;
    const { next, action } = press(gesture.current, key, Date.now(), state.current === "idle");
    setGesture(next);
    if (action === "start") controller.current?.start();
    if (action === "stop") stopRecording(false);
  }

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setSeconds(0);
          setScreenOpen(true);
        }}
        aria-haspopup="dialog"
        aria-expanded={screenOpen}
        className="flex w-full items-center gap-3 rounded-[16px] bg-accent px-4 py-3 text-left text-white transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
      >
        <Mic className="size-7 shrink-0" />
        <span>
          <strong className="block text-[15px] font-semibold">Record a voice note</strong>
          <small className="mt-0.5 block text-[12px] opacity-90">We&apos;ll turn it into text for you.</small>
        </span>
      </button>

      <VoiceRecordingScreen
        open={screenOpen}
        status={status}
        seconds={seconds}
        latched={latched}
        onHoldStart={startHold}
        onHoldEnd={endHold}
        onCancel={cancel}
      />
    </>
  );
}
