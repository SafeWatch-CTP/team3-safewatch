"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, X } from "lucide-react";
import { getDeviceLocation, type Coordinates } from "../_components/device-location";
import { RelativeTime } from "./relative-time-label";
import {
  countPhrases,
  deleteMark,
  isOpen,
  optimisticSummary,
  putMark,
  resultMessage,
  type MarkAnswer,
  type MarkResult,
  type MarkSummaryJson,
} from "./mark-request";

const POSITION_TIMEOUT_MS = 8_000;

const BUTTONS: { answer: MarkAnswer; label: string; Icon: typeof Check }[] = [
  { answer: "STILL_THERE", label: "Still there", Icon: Check },
  { answer: "NOT_THERE", label: "Not there", Icon: X },
];

/**
 * Still there / Not there on a resident report.
 * Behavior: docs/specs/incidents/still-there.md
 *
 * The position is asked for when a button is tapped, never on load, and is
 * sent only to the mark route's distance check. Tapping the pressed button
 * takes the answer back, which needs no position.
 */
export function StillThereButtons({
  incidentId,
  isReporter,
  initial,
}: {
  incidentId: string;
  isReporter: boolean;
  initial: MarkSummaryJson;
}) {
  const router = useRouter();
  const [summary, setSummary] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  // When an answer closes the report the buttons go, and the focus with
  // them; the section heading takes it instead.
  const heading = useRef<HTMLHeadingElement>(null);
  const buttons = useRef<HTMLDivElement>(null);

  const open = isOpen(summary.status);
  const phrases = countPhrases(summary);

  async function answer(choice: MarkAnswer) {
    if (busy) return;
    // Applied at once and rolled back with the reason if location or the
    // server refuses (docs/specs/web.md); the server's reply is the truth.
    const previous = summary;
    const rollBack = (reason: string) => {
      setSummary(previous);
      setMessage(`Your answer wasn't saved. ${reason}`);
    };

    setBusy(true);
    setMessage("");
    setSummary(optimisticSummary(previous, choice, new Date().toISOString()));
    try {
      let result: MarkResult;
      if (previous.yourAnswer === choice) {
        result = await deleteMark(incidentId);
      } else if (isReporter && choice === "NOT_THERE") {
        result = await putMark(incidentId, choice, null);
      } else {
        let position: Coordinates;
        try {
          position = await getDeviceLocation(POSITION_TIMEOUT_MS);
        } catch {
          rollBack("Turn on location to answer. It's only used to check you're near this report.");
          return;
        }
        result = await putMark(incidentId, choice, position);
      }

      if (!result.ok) {
        rollBack(result.message);
        return;
      }
      // Only focus still on the buttons follows them; a user who has moved
      // on (to the directions link, say) is left where they are.
      const hadFocus = buttons.current?.contains(document.activeElement) ?? false;
      setMessage(resultMessage(previous, result.summary));
      setSummary(result.summary);
      // A closed report has a new status and timeline entry to show.
      if (!isOpen(result.summary.status)) {
        if (hadFocus) requestAnimationFrame(() => heading.current?.focus());
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="still-there-heading">
      <h2 id="still-there-heading" ref={heading} tabIndex={-1} className="rounded text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent font-semibold uppercase tracking-wider text-muted">
        Is it still there?
      </h2>

      {open && (
        <div ref={buttons} className="mt-3 grid grid-cols-2 gap-2">
          {BUTTONS.map(({ answer: choice, label, Icon }) => {
            const pressed = summary.yourAnswer === choice;
            return (
              <button
                key={choice}
                type="button"
                aria-pressed={pressed}
                aria-disabled={busy || undefined}
                onClick={() => answer(choice)}
                className={`flex items-center justify-center gap-2 rounded-2xl border px-3 py-3 text-sm font-semibold transition active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-disabled:opacity-60 ${
                  pressed ? "border-accent bg-accent text-white" : "border-border bg-surface text-fg hover:bg-accent/5"
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden />
                {label}
              </button>
            );
          })}
        </div>
      )}

      {open && isReporter && (
        <p className="mt-2 text-xs text-muted">You filed this. Not there closes it now.</p>
      )}

      <p className="mt-2 text-sm text-fg/80">
        {phrases.length === 0 && !summary.lastConfirmedAt ? (
          "No one has confirmed this yet"
        ) : (
          <>
            {phrases.join(" · ")}
            {summary.lastConfirmedAt && (
              <>
                {phrases.length > 0 && " · "}
                Last confirmed <RelativeTime iso={summary.lastConfirmedAt} />
              </>
            )}
          </>
        )}
      </p>

      {/* Never display:none: a hidden live region is outside the accessibility
          tree, so its first message would arrive in a region that has only
          just appeared, and is often not read. */}
      <p role="status" aria-live="polite" className="text-sm font-medium text-fg not-empty:mt-1">
        {message}
      </p>
    </section>
  );
}
