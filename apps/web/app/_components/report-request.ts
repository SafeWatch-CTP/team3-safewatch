// The browser's one call to POST /api/v1/incidents. Kept out of the form so it
// can be unit tested with a stubbed fetch, like _components/location-request.ts.
// Behavior: docs/specs/incidents/self-report.md
import type { CreateSelfReportInput } from "@project/domain/src/zod_schemas/incidents";

export type ReportResult = { ok: true; incidentId: string } | { ok: false; message: string };

export const REPORT_TIMEOUT_MS = 10_000;

// Every outcome, a request that never answers included, resolves to a
// ReportResult, so the form can't be left saving forever.
export async function postSelfReport(
  input: CreateSelfReportInput,
  timeoutMs = REPORT_TIMEOUT_MS
): Promise<ReportResult> {
  let response: Response;
  try {
    response = await fetch("/api/v1/incidents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      return { ok: false, message: "The server took too long to answer. Try again." };
    }
    return { ok: false, message: "Couldn't reach the server. Check your connection and try again." };
  }

  const body = await response.json().catch(() => null);
  if (response.ok && body?.id) {
    return { ok: true, incidentId: body.id };
  }
  // 400 carries the first zod issue, 401 the sign-in line, 500 the generic one.
  // All three are safe to show: the route never lets a raw error through.
  return { ok: false, message: body?.error?.message ?? "Something went wrong. Try again." };
}
