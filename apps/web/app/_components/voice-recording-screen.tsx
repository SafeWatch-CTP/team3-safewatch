"use client";

/**
 * THE RECORDING SCREEN
 * Opens on a tap and holds the gesture: the microphone disc is the control
 * that records, held with a pointer or with Space or Enter.
 * Behavior: docs/specs/incidents/voice-report.md
 *
 * It mounts inside the open <dialog> when there is one, not on <body>. A
 * dialog opened with showModal() sits in the browser's top layer, which beats
 * every z-index, so a portal to <body> would be painted underneath the report
 * sheet instead of covering it.
 */

import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import type { RecorderState } from "./audio-recorder";

// 39 bars: a Gaussian centre with a sine ripple, so the shape reads as a voice
// rather than a bar chart. The heights are fixed; only the scale animates.
const BARS = Array.from({ length: 39 }, (_, i) => ({
  height: 6 + 46 * Math.exp(-(((i - 19) / 8) ** 2)) + 12 * Math.sin(i * 1.7) ** 2,
  delay: -i * 0.09,
}));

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

export function VoiceRecordingScreen({
  open,
  status,
  seconds = 0,
  onHoldStart,
  onHoldEnd,
  onCancel,
}: {
  open: boolean;
  status: RecorderState;
  seconds?: number;
  onHoldStart: (key: number | string) => void;
  onHoldEnd: (key: number | string, discard?: boolean) => void;
  onCancel: () => void;
}) {
  const titleId = useId();
  const card = useRef<HTMLElement>(null);
  const mic = useRef<HTMLButtonElement>(null);

  const recording = status === "recording";
  const finishing = status === "finishing";
  const busy = recording || finishing || status === "requesting";

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // The hold happens here, so the microphone takes focus: a keyboard user
    // holds Space on the control they are looking at.
    mic.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  // The report sheet is the only dialog the app opens at a time; standalone
  // use (no sheet) falls back to the body.
  const host = document.querySelector("dialog[open]") ?? document.body;

  function keyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
      return;
    }
    if (event.key !== "Tab" || !card.current) return;
    const buttons = [...card.current.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    const first = buttons[0];
    const last = buttons.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }

  const headline = finishing
    ? "Finishing recording…"
    : recording
      ? "Release to stop"
      : status === "requesting"
        ? "Allow microphone access…"
        : "Hold the microphone to record";

  return createPortal(
    <div
      onKeyDown={keyDown}
      className="fixed inset-0 z-[1100] grid place-items-center overflow-auto bg-[#edf2f9] p-3 text-fg"
    >
      <section
        ref={card}
        role="region"
        aria-labelledby={titleId}
        className="m-auto w-full max-w-[424px] rounded-[28px] bg-white px-5 pb-6 pt-5 text-center shadow-[0_18px_70px_rgba(22,51,102,0.08)]"
      >
        <header className="relative mb-6 flex min-h-10 items-center justify-center">
          <button
            type="button"
            aria-label="Close voice report"
            onClick={onCancel}
            className="absolute -left-0.5 grid size-11 place-items-center rounded-full text-fg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-6" aria-hidden="true">
              <path d="m15 4-8 8 8 8" />
            </svg>
          </button>
          <h2 id={titleId} className="text-xl font-semibold">
            Voice report
          </h2>
        </header>

        <span className="inline-block rounded-full bg-tint px-3.5 py-[7px] text-[13px] font-semibold text-accent">
          AI transcription
        </span>

        <h3 className="mb-2 mt-4 text-[clamp(22px,5.6vw,26px)] font-bold leading-tight tracking-[-0.7px]">
          Tell us what happened.
        </h3>
        <p className="text-[15px] leading-snug text-muted">
          Speak naturally. Include what happened and where.
        </p>

        {/* The hold target. touch-none keeps a hold from scrolling the card;
            select-none stops the long-press selection that would cancel it. */}
        <button
          ref={mic}
          type="button"
          aria-label="Hold to record"
          aria-pressed={recording}
          disabled={finishing}
          className={`mx-auto mb-4 mt-6 grid size-[132px] touch-none select-none place-items-center rounded-full border-[12px] text-white transition focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent ${
            recording ? "scale-105 border-accent/30 bg-accent-deep" : "border-tint bg-accent"
          }`}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            onHoldStart(e.pointerId);
          }}
          onPointerUp={(e) => onHoldEnd(e.pointerId)}
          onPointerCancel={(e) => onHoldEnd(e.pointerId, true)}
          onLostPointerCapture={(e) => onHoldEnd(e.pointerId, true)}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            if (e.key === " " || e.key === "Enter") {
              e.preventDefault();
              if (!e.repeat) onHoldStart(e.key);
            }
          }}
          onKeyUp={(e) => {
            if (e.key === " " || e.key === "Enter") {
              e.preventDefault();
              onHoldEnd(e.key);
            }
          }}
        >
          <Mic className="size-14" />
        </button>

        <div className="my-4 flex h-[68px] items-center justify-center gap-1" aria-hidden="true">
          {BARS.map((bar, i) => (
            <i
              key={i}
              className={`block w-[3px] max-w-[1vw] rounded-md animate-wave-pulse ${
                recording ? "bg-accent" : "bg-border [animation-play-state:paused]"
              }`}
              style={{ height: `${bar.height}px`, animationDelay: `${bar.delay}s` }}
            />
          ))}
        </div>

        <p
          className={`mb-1 flex items-center justify-center gap-2 text-[15px] ${busy ? "text-accent" : "text-muted"}`}
          role="status"
        >
          {recording && <span className="size-2.5 rounded-full bg-accent" />}
          {headline}
        </p>

        <div
          role="timer"
          aria-label={`${seconds} seconds recorded`}
          className="text-[38px] font-semibold leading-tight tracking-[-1px] tabular-nums"
        >
          {String(Math.floor(seconds / 60)).padStart(2, "0")}:{String(seconds % 60).padStart(2, "0")}
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="mt-6 min-h-12 px-2.5 py-3 text-base text-muted focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
        >
          Cancel recording
        </button>

        <p className="mt-2 text-xs text-muted">You will review the report before submitting.</p>
      </section>
    </div>,
    host
  );
}
