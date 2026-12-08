/**
 * FEED TAB
 * URL: /incident_feed[?category=FIRE]
 *
 * Recent active incidents, newest first, narrowed by an optional category.
 * Runs on the server and reads through the domain package; the category comes
 * from the query string and is validated, never trusted.
 * Behavior: docs/specs/incidents/incident-feed.md
 *
 * force-dynamic: every request (and every refresh) re-reads the list.
 */
import { ListRecentIncidentsSchema } from "@project/domain";
import { Suspense } from "react";
import { SectionErrorBoundary } from "../_components/section-error-boundary";
import { CategoryGridSkeleton, CategoryStrip } from "./category-strip";
import { FeedFilterButton, FeedRefresh } from "./feed-refresh";
import { IncidentFeedList, IncidentFeedListSkeleton } from "./incident-feed-list";
import { requireSignedIn } from "./require-signed-in";
import { Plus_Jakarta_Sans } from "next/font/google";
// The title is the only thing in this face: 600 for "Incident", 800 for "Feed".
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["600", "800"] });

export const dynamic = "force-dynamic";

export default async function IncidentsPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string | string[] }>;
}) {
  await requireSignedIn();

  const { category } = ListRecentIncidentsSchema.parse(await searchParams);

  // The shell insets every page by px-4; the feed runs close to the edge, so it
  // pulls back 4px of that (12px gutter) and sits higher up the screen.
  return (
    <main className="-mx-1 -mt-6 pb-6">
      <div className="min-h-[calc(100dvh-10.5rem)] space-y-4">
        <header className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            {/* Sized against the viewport so the one line never clips between
                the screen edge and the two buttons. */}
            <h1
              className={`${jakarta.className} whitespace-nowrap tracking-[-0.03em]`}
              style={{ fontSize: "clamp(30px, 9vw, 38px)", lineHeight: 1.1 }}
            >
              {/* 800 is this face's heaviest weight, so "Feed" reads bolder by
                  the gap to "Incident" rather than by going heavier itself. */}
              <span className="font-semibold text-[#3B5BDB]">Incident</span>{" "}
              <span className="font-extrabold text-[#1A1A1C]">Feed</span>
            </h1>
            <p className="mt-2 max-w-[290px] text-[15px] font-normal leading-[1.45] text-[#374151]">
              Here&apos;s everything that&apos;s happened near your current location.
            </p>
            <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-white/70 bg-surface/70 px-3 py-1.5">
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                className="text-accent"
                aria-hidden="true"
              >
                <path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Z" />
                <circle cx="12" cy="10" r="2.4" />
              </svg>
              <span className="text-xs font-semibold text-fg">350 5th Ave</span>
              <span className="text-[11px] text-muted">· 1 mi</span>
              <a href="/" className="ml-1 text-[11px] font-bold text-accent underline">
                Change
              </a>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <FeedRefresh />
            <FeedFilterButton />
          </div>
        </header>

        {/* The chips read their own counts, so they stream in beside the list
            instead of holding the whole page behind one query. */}
        <SectionErrorBoundary title="the category filter">
          <Suspense fallback={<CategoryGridSkeleton />}>
            <CategoryStrip current={category} />
          </Suspense>
        </SectionErrorBoundary>

        <SectionErrorBoundary title="the incident feed">
          <Suspense key={category ?? "all"} fallback={<IncidentFeedListSkeleton />}>
            <IncidentFeedList category={category} />
          </Suspense>
        </SectionErrorBoundary>
      </div>
    </main>
  );
}
