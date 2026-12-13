"use client";

// Names the facility control the first time the map is seen in a session.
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

  // showModal() rather than the `open` attribute: Escape, the focus trap and
  // the inert page behind all come from the element. The backdrop is
  // transparent, so the map stays fully visible.
  useEffect(() => {
    if (open) ref.current?.showModal();
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      aria-labelledby="facilities-coachmark-heading"
      className={`coachmark ${FRAME} backdrop:bg-transparent`}
      // Every dismissal — the button, Escape, a click outside — ends here.
      // The element stays mounted once closed (a closed dialog is display:
      // none). Unmounting it mid-gesture would hand the rest of a dismissing
      // touch to the map underneath.
      onClose={() => {
        markCoachmarkSeen(sessionStore());
        // Nothing was focused before the dialog opened itself, so the
        // browser has nowhere to restore focus to. Leaflet gives its
        // container tabindex="0"; put the keyboard back on the map.
        document.querySelector<HTMLElement>(".leaflet-container")?.focus();
      }}
      // Any touch outside the bubble reports the dialog itself as its
      // target. pointerdown, not click: a finger that lands on the map and
      // starts to drag never produces a click. The touch stays captured by
      // the dialog, so it can't also pan the map or open a pin.
      onPointerDown={(event) => {
        if (event.target === ref.current) ref.current?.close();
      }}
    >
      {/* Directly above the facility switch at every width, pointer aimed down.
          The switch is the last visible child of the bottom-left stack
          (inset-x-3 bottom-28 md:bottom-3 in incident-map-leaflet.tsx) and is
          48px tall and 128px wide. The stack clears the nav dock under md, so
          the phone offset is the md one plus that 6.25rem difference. */}
      <div className="absolute left-3 bottom-[11.5rem] w-[min(20rem,calc(100%-5.5rem))] md:bottom-[5.25rem]">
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
            className="absolute right-2 top-2 grid size-11 place-items-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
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
            className="absolute -bottom-2 left-14 size-4 rotate-45 rounded-[3px] bg-accent-deep"
          />
        </div>
      </div>
    </dialog>
  );
}
