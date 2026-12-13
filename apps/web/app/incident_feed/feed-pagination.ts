import type { IncidentFeedPageInput, RecentIncident } from "@project/domain";

export type FeedPage = {
  incidents: RecentIncident[];
  next: NonNullable<IncidentFeedPageInput["before"]> | null;
};

export async function collectFeedPages(
  first: FeedPage,
  depth: number,
  load: (cursor: NonNullable<FeedPage["next"]>) => Promise<FeedPage>
): Promise<FeedPage> {
  const incidents = [...first.incidents];
  let next = first.next;
  for (let n = 1; n < depth && next; n++) {
    const page = await load(next);
    incidents.push(...page.incidents);
    next = page.next;
  }
  return { incidents, next };
}
