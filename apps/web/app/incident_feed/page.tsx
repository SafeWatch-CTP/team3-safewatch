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
import { IncidentFeedSearchSchema, ListRecentIncidentsSchema } from "@project/domain";
import { Suspense } from "react";
import { SectionErrorBoundary } from "../_components/section-error-boundary";
import { CategoryGridSkeleton, CategoryStrip } from "./category-strip";
import { FeedFilterButton, FeedRefresh } from "./feed-refresh";
import { IncidentFeedList, IncidentFeedListSkeleton } from "./incident-feed-list";
import { requireSignedIn } from "./require-signed-in";
import { Plus_Jakarta_Sans } from "next/font/google";
import Link from "next/link";
import { feedHref } from "./categories/mapping";
// The title is the only thing in this face: 600 for "Incident", 800 for "Feed".
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["600", "800"] });

export const dynamic = "force-dynamic";

export const metadata = { title: "Incident feed" };

export default async function IncidentsPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string | string[]; q?: string | string[] }>;
}) {
  await requireSignedIn();

  const params = await searchParams;
  const { category } = ListRecentIncidentsSchema.parse(params);
  const search = IncidentFeedSearchSchema.safeParse(params.q);
  const q = search.success ? search.data : undefined;

  // The shell insets every page by px-4; the feed runs close to the edge, so it
  // pulls back 4px of that (12px gutter) and sits higher up the screen.
  return (
    <main className="-mx-1 -mt-6 pb-6 md:mx-auto md:max-w-6xl">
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
              <a href="/" className="-my-3 ml-1 inline-flex min-h-11 items-center px-1 text-[11px] font-bold text-accent underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                Change
              </a>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <FeedRefresh />
            <FeedFilterButton />
          </div>
        </header>

        <form action="/incident_feed" className="flex gap-2" role="search">
          {category && <input type="hidden" name="category" value={category} />}
          <label htmlFor="incident-search" className="sr-only">Search incidents</label>
          <input
            key={q ?? ""}
            id="incident-search"
            name="q"
            type="search"
            maxLength={100}
            defaultValue={search.success ? q : typeof params.q === "string" ? params.q.slice(0, 100) : ""}
            placeholder="Search incidents"
            className="min-w-0 flex-1 rounded-xl border border-border bg-white px-4 py-3 text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
          <button type="submit" className="rounded-xl bg-accent px-4 py-3 font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            Search
          </button>
          {q && (
            <Link href={feedHref(category)} className="self-center rounded-lg px-2 py-2 text-sm font-semibold text-accent underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              Clear search
            </Link>
          )}
        </form>

        {/* The chips read their own counts, so they stream in beside the list
            instead of holding the whole page behind one query. */}
        <SectionErrorBoundary title="the category filter">
          <Suspense fallback={<CategoryGridSkeleton />}>
            <CategoryStrip current={category} q={q} />
          </Suspense>
        </SectionErrorBoundary>

        {search.success ? (
          <SectionErrorBoundary title="the incident feed">
            <Suspense key={JSON.stringify([category, q])} fallback={<IncidentFeedListSkeleton />}>
              <IncidentFeedList category={category} q={q} />
            </Suspense>
          </SectionErrorBoundary>
        ) : (
          <p role="alert" className="text-sm text-red-700">Enter one search query of at most 100 characters.</p>
        )}
      </div>
    </main>
  );
}
