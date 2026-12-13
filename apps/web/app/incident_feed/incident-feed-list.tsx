import { listIncidentFeedPage, type IncidentFeedPageInput } from "@project/domain";
import { IncidentFeedCards } from "./incident-feed-cards";

export { IncidentFeedListSkeleton } from "./incident-feed-cards";

export async function IncidentFeedList({ category, q }: { category: IncidentFeedPageInput["category"]; q?: string }) {
  const initialPage = await listIncidentFeedPage({ category, q });
  return <IncidentFeedCards key={JSON.stringify([category, q])} category={category} q={q} initialPage={initialPage} />;
}
