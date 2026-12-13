// Counts for the category chips. Derived from the same unfiltered read the feed
// uses, so a chip's number is exactly "how many of these are in the feed right
// now" — capped, like the feed itself, at RECENT_INCIDENTS_LIMIT.
import { listRecentIncidents } from "@project/domain";
import CategoryGrid from "./categories/CategoryGrid";
import { chipIdOf } from "./categories/mapping";

export async function CategoryStrip({ current, q }: { current?: string; q?: string }) {
  const incidents = await listRecentIncidents();

  const counts: Record<string, number> = { all: incidents.length };
  for (const incident of incidents) {
    const id = chipIdOf(incident.category);
    counts[id] = (counts[id] ?? 0) + 1;
  }

  return <CategoryGrid counts={counts} current={current} q={q} />;
}

export { CategoryGridSkeleton } from "./categories/CategoryGrid";
