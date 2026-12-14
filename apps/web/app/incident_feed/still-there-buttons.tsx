"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { RelativeTime } from "./relative-time-label";
import {
  countPhrases,
  isOpen,
  optimisticSummary,
  putMark,
  resultMessage,
  type MarkSummaryJson,
} from "./mark-request";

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

  async function closeReport() {
    if (busy || !isReporter) return;
    const previous = summary;
    setBusy(true);
    setMessage("");
    setSummary(optimisticSummary(previous, "NOT_THERE", new Date().toISOString()));
    try {
      const result = await putMark(incidentId, "NOT_THERE", null);
      if (!result.ok) {
        setSummary(previous);
        setMessage(result.message);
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
        Report status
      </h2>
      {open && (
        <p className="mt-2 text-sm text-muted">
          Community voting is paused because we can’t verify proximity. Only the reporter can close this report.
        </p>
      )}
      {open && isReporter && (
        <div ref={buttons}>
          <button type="button" aria-disabled={busy} onClick={closeReport}
            className="mt-3 rounded-2xl border border-border px-4 py-3 font-semibold focus-visible:outline-accent">
            {busy ? "Closing…" : "Close my report"}
          </button>
        </div>
      )}

      <p className="mt-2 text-sm text-fg/80">
        {phrases.length === 0 && !summary.lastConfirmedAt ? (
          "No prior confirmations"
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
