"use client";

/**
 * THE REPORT BUTTON ON THE MAP
 * A disc with a megaphone and a label under it, above the bottom navigation.
 * Carries the navigation bar's own gradient and shadow so the two read as one
 * set of controls. Pulls the report sheet up.
 * Behavior: docs/specs/incidents/self-report.md
 */

import { useState } from "react";
import { BottomSheet } from "@/components/bottom-sheet";
import { ReportForm } from "./report-form";

function Megaphone() {
  return (
    <svg viewBox="0 0 24 24" className="size-8" aria-hidden="true">
      {/* Cone, handle and three sound lines. Drawn here rather than imported:
          the app ships no icon library. */}
      <path
        fill="currentColor"
        d="M15.8 4.3a1 1 0 0 1 1.5.9v13.6a1 1 0 0 1-1.5.9L10 16.5v2.2a1.8 1.8 0 0 1-3.5.6L5.2 15H5a2.2 2.2 0 0 1-2.2-2.2v-1.6A2.2 2.2 0 0 1 5 9h2.4Z"
      />
      <path
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        d="M19.6 9.3h2.1M19.6 12h2.3M19.6 14.7l2 .9"
      />
    </svg>
  );
}

export function ReportFab() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="group flex flex-col items-center gap-1.5 focus-visible:outline-none"
      >
        <span className="grid size-[58px] place-items-center rounded-full bg-linear-to-b from-accent-deep to-nav-deep text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_8px_28px_rgba(16,48,127,0.45)] transition-transform group-active:scale-95 group-focus-visible:outline-2 group-focus-visible:outline-offset-4 group-focus-visible:outline-accent">
          <Megaphone />
        </span>
        {/* The label sits on map tiles, so it carries a white halo rather than
            relying on the tile behind it staying light. */}
        <span className="text-[13px] font-bold text-fg [text-shadow:0_1px_3px_rgb(255_255_255),0_0_8px_rgb(255_255_255)]">
          Report
        </span>
      </button>

      <BottomSheet open={open} onClose={() => setOpen(false)} title="Report an Incident" tone="surface">
        <ReportForm onDone={() => setOpen(false)} />
      </BottomSheet>
    </>
  );
}
