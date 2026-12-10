import { getMarkSummary } from "@project/domain";
import { StillThereButtons } from "./still-there-buttons";

/**
 * The Still there / Not there section of a resident report's detail page,
 * loaded on its own so a slow or failed read affects only this section
 * (docs/specs/web.md, "Async honesty"). The page wraps it in a Suspense
 * boundary and a SectionErrorBoundary.
 * Behavior: docs/specs/incidents/still-there.md
 */
export async function StillThereSection({
  incidentId,
  userId,
  isReporter,
}: {
  incidentId: string;
  userId: string;
  isReporter: boolean;
}) {
  const marks = await getMarkSummary(incidentId, userId);
  // The incident was read a moment ago by the page; gone now means deleted.
  if (!marks) return null;

  return (
    <StillThereButtons
      incidentId={incidentId}
      isReporter={isReporter}
      initial={{
        status: marks.status,
        stillThere: marks.stillThere,
        notThere: marks.notThere,
        lastConfirmedAt: marks.lastConfirmedAt?.toISOString() ?? null,
        yourAnswer: marks.yourAnswer,
      }}
    />
  );
}

export function StillThereSkeleton() {
  return (
    <section aria-label="Is it still there? Loading" aria-busy="true">
      <div className="h-3 w-32 animate-pulse rounded bg-border" />
      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="h-12 animate-pulse rounded-2xl bg-border/70" />
        <div className="h-12 animate-pulse rounded-2xl bg-border/70" />
      </div>
      <div className="mt-2 h-4 w-48 animate-pulse rounded bg-border/70" />
    </section>
  );
}
