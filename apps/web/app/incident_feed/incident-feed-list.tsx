// The feed list and its cards. One card = tinted category disc, live/category
// line, severity pill, title, body, address, then a meta footer.
// Behavior: docs/specs/incidents/incident-feed.md
import Link from "next/link";
import { listRecentIncidents, type ListRecentIncidentsInput } from "@project/domain";
import { CommunityReportLabel } from "../_components/community-report-label";
import { RefreshButton } from "../_components/refresh-button";
import { categoryArt } from "./categories/mapping";
import { categoryLabel, SEVERITY_LABELS } from "./labels";
import { RelativeTime } from "./relative-time-label";

const SEVERITY_STYLE: Record<string, string> = {
  LOW: "bg-[#EAF1FE] text-[#2F6FEB]",
  MEDIUM: "bg-[#FFF6E0] text-[#B26A00]",
  HIGH: "bg-[#FDECEA] text-[#E03E2D]",
  CRITICAL: "bg-[#FBE3E0] text-[#B3261E]",
};

// An "Updated" line only earns its place once the update is a minute clear of
// the report itself; below that the two timestamps read as the same moment.
const UPDATE_GAP_MS = 60_000;

function AiSummaryChip({ summary }: { summary: string | null}) {
  if(!summary) return null;
  return (
    <span className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#F2F2F7] px-3 py-1.5 text-[12.5px] font-semibold text-[#3A3A3C]">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 2l2.2 5.8L20 10l-5.8 2.2L12 18l-2.2-5.8L4 10l5.8-2.2L12 2Z" />
      </svg>
      AI summary
    </span>
  );
}

function PinIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      className="shrink-0"
      aria-hidden="true"
    >
      <path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Z" />
      <circle cx="12" cy="10" r="2.4" />
    </svg>
  );
}

export async function IncidentFeedList({
  category,
}: {
  category: ListRecentIncidentsInput["category"];
}) {
  const incidents = await listRecentIncidents({ category });

  if (incidents.length === 0) {
    return (
      <div className="space-y-3 rounded-2xl border border-white/70 bg-surface/70 p-6 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1px_3px_rgba(47,85,232,0.08)] backdrop-blur-md">
        {category ? (
          <>
            <p className="text-muted">No {categoryLabel(category)} incidents right now.</p>
            <Link
              href="/incident_feed"
              className="inline-block rounded-lg px-3 py-1.5 text-sm font-medium text-accent underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Show all
            </Link>
          </>
        ) : (
          <>
            <p className="text-muted">No active incidents right now.</p>
            <RefreshButton label="Check again" pendingLabel="Checking…" />
          </>
        )}
      </div>
    );
  }

  const query = category ? `?category=${category}` : "";

  return (
    <div className="space-y-3">
      <FeedCountBar count={incidents.length} filtered={Boolean(category)} />

      {/* Two columns of cards from lg: docs/specs/design-system.md, "The page shell". */}
      <ul className={CARD_GRID_CLASS}>
        {incidents.map((incident) => {
          const art = categoryArt(incident.category);
          const severity = String(incident.severity).toUpperCase();
          const edited = incident.updatedAt.getTime() - incident.createdAt.getTime() >= UPDATE_GAP_MS;

          return (
            <li key={incident.id}>
              <Link
                href={`/incident_feed/${incident.id}${query}`}
                className="block rounded-[20px] border border-[#E8E8ED] bg-white p-4 lg:h-full shadow-[0_2px_8px_rgba(16,24,64,0.06)] transition hover:border-[#C9D2F5] hover:shadow-[0_6px_18px_rgba(59,91,219,0.14)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B5BDB]"
              >
                <div className="flex gap-3">
                  <span
                    aria-hidden="true"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
                    style={{ backgroundColor: art.tint, color: art.strong }}
                  >
                    <svg viewBox="0 0 24 24" className="h-[22px] w-[22px]">
                      <path d={art.path} fill="currentColor" />
                    </svg>
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="flex min-w-0 flex-wrap items-center gap-1.5 text-[12.5px] font-semibold text-[#8E8E93]">
                        <span className="h-2 w-2 rounded-full bg-[#E03E2D]" />
                        <span className="text-[#E03E2D]">Live</span>
                        <span aria-hidden="true">·</span>
                        <span>{categoryLabel(incident.category)}</span>
                        {incident.isCommunityReport && (
                          <CommunityReportLabel className="ml-0.5 text-[11px]" />
                        )}
                      </p>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.04em] ${
                          SEVERITY_STYLE[severity] ?? SEVERITY_STYLE.LOW
                        }`}
                      >
                        {SEVERITY_LABELS[incident.severity] ?? incident.severity}
                      </span>
                    </div>

                    <h2 className="mt-1.5 text-[17px] font-bold leading-[1.28] tracking-[-0.01em] text-[#1A1A1C]">
                      {incident.title}
                    </h2>
                  </div>
                </div>

                {(incident.aiSummary ?? incident.description) && (
                  <p className="mt-3 line-clamp-3 text-[14.5px] leading-[1.55] text-[#3A3A3C]">
                    {incident.aiSummary ?? incident.description}
                  </p>
                )}

                <p className="mt-3 flex items-center gap-1.5 text-[13px] text-[#8E8E93]">
                  <PinIcon />
                  <span className="min-w-0 truncate">{incident.address ?? "Location unavailable"}</span>
                </p>

                <div className="mt-3 flex items-center gap-2 border-t border-[#F0F0F4] pt-3 text-[12.5px] text-[#8E8E93]">
                  <RelativeTime iso={incident.createdAt.toISOString()} />

                  {incident.updateCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {incident.updateCount} report{incident.updateCount === 1 ? "" : "s"}
                      </span>
                    </>
                  )}

                  {edited && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-bold text-[#3B5BDB]">
                        Updated <RelativeTime iso={incident.updatedAt.toISOString()} />
                      </span>
                    </>
                  )}

                  <AiSummaryChip summary={incident.aiSummary} />

                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="shrink-0 text-[#C2C2C9]"
                    aria-hidden="true"
                  >
                    <path d="m9 6 6 6-6 6" />
                  </svg>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function FeedCountBar({ count, filtered }: { count: number; filtered: boolean }) {
  return (
    <div className="-mx-3 flex items-center justify-between border-y border-[#E4E7F4] bg-[#F6F7FD] px-4 py-2">
      <span className="text-[15px] font-semibold text-[#374151]">
        {count} incident{count === 1 ? "" : "s"} · Newest first
      </span>
      <Link
        href="/incident_feed"
        aria-disabled={filtered ? undefined : "true"}
        className="rounded text-[15px] font-extrabold text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        Clear
      </Link>
    </div>
  );
}

const CARD_GRID_CLASS = "space-y-3 lg:grid lg:grid-cols-2 lg:gap-3 lg:space-y-0";

// Same footprint as three cards, so nothing jumps when the list arrives.
export function IncidentFeedListSkeleton() {
  return (
    <div aria-busy="true">
      <p role="status" className="sr-only">
        Loading incidents…
      </p>
      <div aria-hidden="true" className="space-y-3">
        <div className="-mx-3 h-[41px] border-y border-[#E4E7F4] bg-[#F6F7FD]" />
        <div className={CARD_GRID_CLASS}>
          {[0, 1, 2].map((row) => (
            <div
              key={row}
              className="h-[188px] animate-pulse rounded-[20px] border border-[#E8E8ED] bg-white/70 shadow-[0_2px_8px_rgba(16,24,64,0.06)]"
            />
          ))}
        </div>
      </div>
    </div>
  );
}
