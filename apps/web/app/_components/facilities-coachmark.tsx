"use client";

// Names the P/F/E control the first time the map is seen in a session.
// Behavior: docs/specs/incidents/facilities-coachmark.md.
import { useEffect, useRef, useState } from "react";
import {
  markCoachmarkSeen,
  sessionStore,
  shouldOpenCoachmark,
} from "./facilities-coachmark-state";

// A modal <dialog> is in the top layer, so it is positioned against the
// viewport and not against the map's frame. These repeat the frame's own
// centring (map-screen.tsx) so the bubble lands beside the control on a
// desktop as well as on a phone.
const FRAME =
  "fixed inset-y-0 left-1/2 m-0 h-full max-h-none w-full max-w-phone -translate-x-1/2 bg-transparent p-0 md:left-30 md:right-0 md:w-auto md:max-w-none md:translate-x-0";

export function FacilitiesCoachmark() {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  // Read after mount: the server render has no sessionStorage.
  useEffect(() => {
    if (shouldOpenCoachmark(sessionStore())) setOpen(true);
  }, []);

  // showModal() rather than the `open` attribute: the scrim, Escape, the
  // focus trap and the inert page behind all come from the element.
  useEffect(() => {
    if (open) ref.current?.showModal();
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      aria-labelledby="facilities-coachmark-heading"
      className={`coachmark ${FRAME} backdrop:bg-scrim/50`}
      // Every dismissal — the button, Escape, a click outside — ends here.
      onClose={() => {
        markCoachmarkSeen(sessionStore());
        setOpen(false);
        // Nothing was focused before the dialog opened itself, so the
        // browser has nowhere to restore focus to. Leaflet gives its
        // container tabindex="0"; put the keyboard back on the map.
        document.querySelector<HTMLElement>(".leaflet-container")?.focus();
      }}
      // A click on the backdrop reports the dialog itself as its target.
      // The map behind is inert, so this click can't also pan it.
      onClick={(event) => {
        if (event.target === ref.current) ref.current?.close();
      }}
    >
      {/* On a phone, left of the control column (right-3, top-[38%] in
          incident-map-leaflet.tsx). From md the map is wide enough that the
          column is far from the P/F/E switch, so the bubble sits directly
          above the switch (left-3, bottom-3 in incident-map-leaflet.tsx; the
          switch is 48px tall and 128px wide) with the pointer aimed down. */}
      <div className="absolute right-[4.25rem] top-[34%] w-[min(20rem,calc(100%-5.5rem))] md:left-3 md:right-auto md:top-auto md:bottom-[5.25rem]">
        <div className="relative rounded-3xl bg-accent-deep p-5 pr-12 text-white shadow-[0_18px_40px_rgba(10,23,66,0.55)]">
          <h2 id="facilities-coachmark-heading" className="text-lg font-semibold">
            Nearby facilities
          </h2>
          <p className="mt-1 text-sm text-white/80">
            Tap here to see police, fire and emergency departments near you.
          </p>

          <button
            type="button"
            onClick={() => ref.current?.close()}
            aria-label="Close"
            className="absolute right-3 top-3 grid size-9 place-items-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="size-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>

          {/* Decorative: the pointer at the control. */}
          <span
            aria-hidden="true"
            className="absolute -right-2 top-12 size-4 rotate-45 md:right-auto md:top-auto md:-bottom-2 md:left-14 rounded-[3px] bg-accent-deep"
          />
        </div>
      </div>
    </dialog>
  );
}
