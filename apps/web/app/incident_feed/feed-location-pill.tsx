import { getSavedLocation } from "@project/domain";
import { FeedLocation } from "./feed-location";

// Reads the saved point on the server, in its own Suspense boundary on the
// feed page; an unreachable store gives no point, not an error.
export async function FeedLocationPill({ userId }: { userId: string }) {
  const saved = await getSavedLocation(userId);
  return <FeedLocation userId={userId} saved={saved} />;
}

// The pill's footprint, so the header does not jump when it arrives.
export function FeedLocationSkeleton() {
  return <div aria-hidden="true" className="mt-3 h-[30px] w-44 animate-pulse rounded-full bg-surface/70" />;
}
