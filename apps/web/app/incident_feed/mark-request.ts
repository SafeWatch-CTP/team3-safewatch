// The browser's calls to /api/v1/incidents/[id]/mark, and the wording of the
// counts line. Kept out of the component so both are unit tested without a
// DOM, like _components/report-request.ts.
// Behavior: docs/specs/incidents/still-there.md

export type MarkAnswer = "STILL_THERE" | "NOT_THERE";

/** The route's 200 body: MarkSummary after JSON (the date is a string). */
export type MarkSummaryJson = {
  status: string;
  stillThere: number;
  notThere: number;
  lastConfirmedAt: string | null;
  yourAnswer: MarkAnswer | null;
};

export type MarkResult = { ok: true; summary: MarkSummaryJson } | { ok: false; message: string };

export const MARK_TIMEOUT_MS = 10_000;

const OPEN_STATUSES = ["ACTIVE", "INVESTIGATING"];

export const isOpen = (status: string) => OPEN_STATUSES.includes(status);

async function call(url: string, init: RequestInit, timeoutMs: number): Promise<MarkResult> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      return { ok: false, message: "The server took too long to answer. Try again." };
    }
    return { ok: false, message: "Couldn't reach the server. Check your connection and try again." };
  }

  const body = await response.json().catch(() => null);
  if (response.ok && body && typeof body.stillThere === "number") {
    return { ok: true, summary: body as MarkSummaryJson };
  }
  // Every refusal the route sends (too far, closed, not markable) carries a
  // message written to be shown; a raw error never reaches it.
  return { ok: false, message: body?.error?.message ?? "Something went wrong. Try again." };
}

/** Answer, or switch answers. `position` is null only for the reporter's own Not there. */
export function putMark(
  incidentId: string,
  answer: MarkAnswer,
  position: { latitude: number; longitude: number } | null,
  timeoutMs = MARK_TIMEOUT_MS,
): Promise<MarkResult> {
  return call(
    `/api/v1/incidents/${encodeURIComponent(incidentId)}/mark`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(position ? { answer, ...position } : { answer }),
    },
    timeoutMs,
  );
}

/** Take the answer back. Needs no position. */
export function deleteMark(incidentId: string, timeoutMs = MARK_TIMEOUT_MS): Promise<MarkResult> {
  return call(`/api/v1/incidents/${encodeURIComponent(incidentId)}/mark`, { method: "DELETE" }, timeoutMs);
}

/**
 * The counts, as short phrases. A count of zero is left out; an empty list
 * plus no confirmation time means nobody has answered yet.
 */
export function countPhrases(summary: Pick<MarkSummaryJson, "stillThere" | "notThere">): string[] {
  const phrases: string[] = [];
  if (summary.stillThere > 0) {
    phrases.push(`Confirmed by ${summary.stillThere} ${summary.stillThere === 1 ? "person" : "people"}`);
  }
  if (summary.notThere > 0) {
    phrases.push(`${summary.notThere} ${summary.notThere === 1 ? "says" : "say"} it's gone`);
  }
  return phrases;
}

/** What the live region says after a successful answer. */
export function resultMessage(before: MarkSummaryJson, after: MarkSummaryJson): string {
  if (isOpen(before.status) && !isOpen(after.status)) {
    return "Report closed. It leaves the map and the feed shortly.";
  }
  if (after.yourAnswer === null) return "Your answer was taken back.";
  return after.yourAnswer === "STILL_THERE"
    ? "Thanks. You said it's still there."
    : "Thanks. You said it's not there.";
}
