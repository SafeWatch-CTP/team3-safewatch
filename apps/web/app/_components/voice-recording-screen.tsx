"use client";

/**
 * THE RECORDING SCREEN
 * Opens on a tap and holds the gesture: the microphone disc is the control
 * that records, held with a pointer or with Space or Enter.
 * Behavior: docs/specs/incidents/voice-report.md
 *
 * It is its own <dialog>, opened with showModal() and portalled to <body>.
 * The top layer is what makes that work: it paints above the report sheet
 * whatever the z-index, and the browser supplies the focus trap, the
 * inert background and Escape. Rendering inside the sheet instead made the
 * sheet the containing block for this view, which tied it to the sheet's
 * scroll position and made the entrance animation jump.
 */

import { useEffect, useId, useRef, useState } from "react";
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

// Shown on the disc while it is held. Not a Stop control: the disc is the only
// control, and releasing it is what stops the recording (voice-report.md).
function Square({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <rect x="6" y="6" width="12" height="12" rx="2.5" />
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
  const dialog = useRef<HTMLDialogElement>(null);

  // `open` is the caller's intent; `mounted` is what is on screen. They differ
  // for the length of the exit animation, which is the whole reason the view
  // slides out instead of vanishing.
  const [mounted, setMounted] = useState(open);
  const leaving = mounted && !open;

  const recording = status === "recording";
  const finishing = status === "finishing";
  const busy = recording || finishing || status === "requesting";

  useEffect(() => {
    if (open) setMounted(true);
  }, [open]);

  useEffect(() => {
    if (!mounted) return;
    const node = dialog.current;
    if (node && !node.open) node.showModal();

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // The hold happens here, so the microphone takes focus: a keyboard user
    // holds Space on the control they are looking at.
    mic.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mounted]);

  // The browser fires `cancel` on Escape. Closing is the caller's decision, so
  // the default close is prevented and the discard runs instead; the exit
  // animation then plays on the way out.
  function cancelEvent(event: React.SyntheticEvent<HTMLDialogElement>) {
    event.preventDefault();
    onCancel();
  }

  // Unmount only once the leaving animation has finished. `animationend`
  // bubbles from the card, and the bars animate too, so the leaving guard
  // matters: without it every bar cycle would unmount the view.
  function animationEnd(event: React.AnimationEvent<HTMLDialogElement>) {
    if (!leaving || event.target !== event.currentTarget) return;
    dialog.current?.close();
    setMounted(false);
  }

  if (!mounted || typeof document === "undefined") return null;

  // The report sheet is the only dialog the app opens at a time; standalone
  // use (no sheet) falls back to the body.
  // A modal <dialog> keeps Tab inside itself and makes the rest of the page
  // inert, so this view needs no focus trap of its own.

  const headline = finishing
    ? "Finishing recording…"
    : recording
      ? "Release to stop"
      : status === "requesting"
        ? "Allow microphone access…"
        : "Hold the microphone to record";

  // The animation sits on the <dialog> itself, as components/bottom-sheet.tsx
  // does it: showModal() flips the element from display:none to block, and
  // that flip is what starts the keyframes. On a descendant they never run.
  return createPortal(
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={cancelEvent}
      onAnimationEnd={animationEnd}
      className={`mx-auto mb-0 mt-auto max-h-[85dvh] w-full max-w-phone overflow-y-auto overscroll-contain rounded-t-3xl border border-b-0 border-border bg-surface p-0 text-fg shadow-[0_-8px_40px_rgba(38,59,152,0.18)] backdrop:bg-scrim/40 backdrop:backdrop-blur-[3px] md:my-auto md:max-w-lg md:rounded-3xl md:border-b ${
        leaving
          ? "animate-sheet-down backdrop:animate-fade-out"
          : "animate-sheet-up backdrop:animate-fade-in"
      }`}
    >
      <section ref={card} className="px-5 pb-7 pt-6 text-center">
        {/* The sheet's own grab handle, decorative: this view is dismissed by
            Cancel or Escape, not by dragging. */}
        <div aria-hidden="true" className="mx-auto mb-5 h-1 w-10 rounded-full bg-accent/30 md:hidden" />

        {/* The screen's name for assistive tech only: the chip and headline
            below say the same thing on screen. */}
        <h2 id={titleId} className="sr-only">
          Voice report
        </h2>

        <span className="inline-block rounded-full bg-tint px-3.5 py-[7px] text-[13px] font-semibold text-accent">
          AI transcription
        </span>

        <h3 className="mb-2 mt-4 text-[clamp(22px,5.6vw,26px)] font-bold leading-tight tracking-[-0.7px]">
          Tell us what happened.
        </h3>
        <p className="text-[15px] leading-snug text-muted">
          Speak naturally. Include what happened and where.
        </p>

        <div
          role="timer"
          aria-label={`${seconds} seconds recorded`}
          className="text-[38px] font-semibold leading-tight tracking-[-1px] tabular-nums"
        >
          {String(Math.floor(seconds / 60)).padStart(2, "0")}:{String(seconds % 60).padStart(2, "0")}
        </div>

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
          {recording ? <Square className="size-12" /> : <Mic className="size-14" />}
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

        <button
          type="button"
          onClick={onCancel}
          className="mt-6 inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full border border-accent/15 bg-tint/50 px-5 py-3 text-[15px] font-semibold text-fg transition-colors hover:border-accent/35 hover:bg-tint hover:text-accent active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-[17px] shrink-0" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
          Cancel recording
        </button>

        {/* The two things the reporter should know before speaking, in one
            panel rather than loose lines: what happens next, and that the
            words will be the model's. Spec: voice-transcription.md */}
        <ul className="mt-5 grid gap-3 rounded-[20px] border border-accent/10 bg-tint/40 px-4 py-4 text-left">
          <li className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 text-[13px] leading-relaxed text-muted">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-5 shrink-0 text-accent" aria-hidden="true">
              <path d="M9 4h6v3H9zM7 5H5v15h14V5h-2" />
              <path d="m9 13 2 2 4-4" />
            </svg>
            <span>You will review the report before submitting.</span>
          </li>
          <li className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 border-t border-accent/10 pt-3 text-[13px] leading-relaxed text-muted">
            <svg viewBox="0 0 24 24" fill="currentColor" className="size-5 shrink-0 text-accent" aria-hidden="true">
              <path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8Z" />
            </svg>
            <span>This text is generated by AI and may contain mistakes.</span>
          </li>
        </ul>
      </section>
    </dialog>,
    document.body
  );
}
