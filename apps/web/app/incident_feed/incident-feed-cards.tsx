"use client";

// The feed list and its cards. One card = tinted category disc, live/category
// line, severity pill, title, body, address, then a meta footer.
// Behavior: docs/specs/incidents/incident-feed.md
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { IncidentFeedPageInput } from "@project/domain";
import { CommunityReportLabel } from "../_components/community-report-label";
import { RefreshButton } from "../_components/refresh-button";
import { Announce } from "../_components/announce";
import { categoryArt, feedHref, feedQuery } from "./categories/mapping";
import { categoryLabel, SEVERITY_LABELS } from "./labels";
import { RelativeTime } from "./relative-time-label";
import { collectFeedPages, type FeedPage } from "./feed-pagination";

// Each text colour reaches 4.5:1 on its own fill: the pill is 10px text.
const SEVERITY_STYLE: Record<string, string> = {
  LOW: "bg-[#EAF1FE] text-[#1C62E9]",
  MEDIUM: "bg-[#FFF6E0] text-[#A05F00]",
  HIGH: "bg-[#FDECEA] text-[#CB2E1E]",
  CRITICAL: "bg-[#FBE3E0] text-[#B3261E]",
};

// "Updated" is the newest timeline update, so it always points at something
// the detail page shows. It only earns its place once that update is a minute
// clear of the report itself; below that the two read as the same moment.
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

async function fetchPage(category: IncidentFeedPageInput["category"], q: string | undefined, before: FeedPage["next"], signal: AbortSignal): Promise<FeedPage> {
  const params = new URLSearchParams();
  if (category) params.set("category", category);
  if (q) params.set("q", q);
  if (before) {
    params.set("createdAt", before.createdAt);
    params.set("id", before.id);
  }
  const response = await fetch(`/api/v1/incidents/feed?${params}`, { signal, cache: "no-store" });
  if (!response.ok) throw new Error(`Feed page request failed (${response.status})`);
  const result: FeedPage = await response.json();
  return {
    ...result,
    incidents: result.incidents.map((incident) => ({
      ...incident,
      createdAt: new Date(incident.createdAt),
      lastUpdateAt: incident.lastUpdateAt === null ? null : new Date(incident.lastUpdateAt),
    })),
  };
}

export function IncidentFeedCards({
  category,
  q,
  initialPage,
}: {
  category: IncidentFeedPageInput["category"];
  q?: string;
  initialPage: FeedPage;
}) {
  const router = useRouter();
  const [page, setPage] = useState(initialPage);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<"load" | "refresh" | null>(null);
  const depth = useRef(1);
  const request = useRef<AbortController | null>(null);
  const lastInitialPage = useRef(initialPage);
  // After Load more, focus goes to the first card it added: the button may
  // be gone (no more pages), and the new cards are what the user asked for.
  const list = useRef<HTMLUListElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const focusFrom = useRef<number | null>(null);
  // Set by a press that may remove its own button: "Check again" when it
  // finds incidents, Load more when the last page comes back empty, a retry
  // that leaves no more pages. If focus has fallen to the page once the new
  // list renders, the count line takes it, or the empty card's message when
  // there is no count. Focus the user has moved elsewhere meanwhile stays put.
  const rescue = useRef(false);

  useEffect(() => {
    const active = document.activeElement;
    const fallen = !active || active === document.body;
    if (focusFrom.current !== null) {
      const card = list.current?.children[focusFrom.current]?.querySelector("a");
      focusFrom.current = null;
      rescue.current = false;
      if (fallen || active === more.current) card?.focus();
      return;
    }
    if (!rescue.current) return;
    rescue.current = false;
    if (fallen) document.getElementById(FEED_COUNT_ID)?.focus();
  }, [page]);

  useEffect(() => {
    if (lastInitialPage.current === initialPage) return;
    lastInitialPage.current = initialPage;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    const refresh = async () => {
      try {
        const refreshed = await collectFeedPages(initialPage, depth.current, (next) =>
          fetchPage(category, q, next, controller.signal)
        );
        if (!controller.signal.aborted) {
          setPage(refreshed);
          setError(null);
        }
      } catch (caught) {
        if (!controller.signal.aborted) {
          console.error("incident-feed-refresh-error", caught);
          setError("refresh");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void refresh();
    return () => controller.abort();
  }, [category, q, initialPage]);

  useEffect(() => () => request.current?.abort(), []);

  const loadMore = async () => {
    if (!page.next || loading) return;
    rescue.current = true;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(null);
    try {
      const result = await fetchPage(category, q, page.next, controller.signal);
      if (!controller.signal.aborted) {
        setPage((previous) => {
          if (result.incidents.length > 0) focusFrom.current = previous.incidents.length;
          return { incidents: [...previous.incidents, ...result.incidents], next: result.next };
        });
        depth.current++;
      }
    } catch (caught) {
      if (!controller.signal.aborted) {
        console.error("incident-feed-load-more-error", caught);
        setError("load");
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  const incidents = page.incidents;

  if (incidents.length === 0) {
    // "Check again" goes with this card when it finds incidents. The message
    // carries the count line's id, so a rescue has somewhere to land here too.
    const emptyMessage = q
      ? "No incidents match your search."
      : category
        ? `No ${categoryLabel(category)} incidents right now.`
        : "No active incidents right now.";
    return (
      <div
        onClickCapture={() => {
          rescue.current = true;
        }}
        className="space-y-3 rounded-2xl border border-white/70 bg-surface/70 p-6 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1px_3px_rgba(47,85,232,0.08)] backdrop-blur-md">
        <Announce text={emptyMessage} />
        <p
          id={FEED_COUNT_ID}
          tabIndex={-1}
          className="rounded text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {emptyMessage}
        </p>
        {q ? (
          <Link href={feedHref(category)} className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-accent underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            Clear search
          </Link>
        ) : category ? (
          <Link
            href="/incident_feed"
            className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-accent underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Show all
          </Link>
        ) : (
          <RefreshButton label="Check again" pendingLabel="Checking…" />
        )}
      </div>
    );
  }

  const query = feedQuery(category, q);

  return (
    <div className="space-y-3">
      <FeedCountBar count={incidents.length} filtered={Boolean(category)} q={q} />
      <Announce
        text={`${incidents.length} incident${incidents.length === 1 ? "" : "s"}${
          category ? ` in ${categoryLabel(category)}` : ""
        }${q ? ` matching "${q}"` : ""}.`}
      />

      {/* Two columns of cards from lg: docs/specs/design-system.md, "The page shell". */}
      <ul ref={list} className={CARD_GRID_CLASS}>
        {incidents.map((incident) => {
          const art = categoryArt(incident.category);
          const severity = String(incident.severity).toUpperCase();
          const { lastUpdateAt } = incident;
          const updatedAt =
            lastUpdateAt && lastUpdateAt.getTime() - incident.createdAt.getTime() >= UPDATE_GAP_MS
              ? lastUpdateAt
              : null;
          // The whole card is the link, so without these its name would be
          // every word on it, the full description included. It is named by
          // the title, the category line and the severity, and described by
          // the address.
          const cardId = `incident-card-${incident.id}`;

          return (
            <li key={incident.id}>
              <Link
                href={`/incident_feed/${incident.id}${query}`}
                aria-labelledby={`${cardId}-title ${cardId}-meta ${cardId}-severity`}
                aria-describedby={`${cardId}-address`}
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
                      <p
                        id={`${cardId}-meta`}
                        className="flex min-w-0 flex-wrap items-center gap-1.5 text-[12.5px] font-semibold text-muted"
                      >
                        <span className="h-2 w-2 rounded-full bg-[#E03E2D]" />
                        <span className="text-[#DB3220]">Live</span>
                        <span aria-hidden="true">·</span>
                        <span>{categoryLabel(incident.category)}</span>
                        {incident.sourceLabel && (
                          <span className="rounded-full bg-[#F2F2F7] px-2 py-0.5 text-[10px] font-bold text-[#3A3A3C]">
                            {incident.sourceLabel}
                          </span>
                        )}
                        {incident.isCommunityReport && (
                          <CommunityReportLabel className="ml-0.5 text-[11px]" />
                        )}
                      </p>
                      <span
                        id={`${cardId}-severity`}
                        className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.04em] ${
                          SEVERITY_STYLE[severity] ?? SEVERITY_STYLE.LOW
                        }`}
                      >
                        {SEVERITY_LABELS[incident.severity] ?? incident.severity}
                        <span className="sr-only"> severity</span>
                      </span>
                    </div>

                    <h2 id={`${cardId}-title`} className="mt-1.5 text-[17px] font-bold leading-[1.28] tracking-[-0.01em] text-[#1A1A1C]">
                      {incident.title}
                    </h2>
                  </div>
                </div>

                {(incident.aiSummary ?? incident.description) && (
                  <p className="mt-3 line-clamp-3 text-[14.5px] leading-[1.55] text-[#3A3A3C]">
                    {incident.aiSummary ?? incident.description}
                  </p>
                )}

                <p id={`${cardId}-address`} className="mt-3 flex items-center gap-1.5 text-[13px] text-muted">
                  <PinIcon />
                  <span className="min-w-0 truncate">{incident.address ?? "Location unavailable"}</span>
                </p>

                <div className="mt-3 flex items-center gap-2 border-t border-[#F0F0F4] pt-3 text-[12.5px] text-muted">
                  <RelativeTime iso={incident.createdAt.toISOString()} />

                  {incident.updateCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {incident.updateCount} report{incident.updateCount === 1 ? "" : "s"}
                      </span>
                    </>
                  )}

                  {updatedAt && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-bold text-[#3B5BDB]">
                        Updated <RelativeTime iso={updatedAt.toISOString()} />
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
      {error && (
        <p role="alert" className="text-sm text-red-700">
          Couldn&apos;t update the incident feed. Please try again.
        </p>
      )}
      {(page.next || error === "refresh") && (
        <button
          ref={more}
          type="button"
          onClick={
            error === "refresh"
              ? () => {
                  if (loading) return;
                  rescue.current = true;
                  router.refresh();
                }
              : loadMore
          }
          aria-disabled={loading || undefined}
          className="w-full rounded-xl border border-border bg-white px-4 py-3 font-semibold text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-disabled:opacity-60"
        >
          {loading ? "Loading…" : error ? "Try again" : "Load more"}
        </button>
      )}
    </div>
  );
}

// Where focus goes when the control that held it leaves (see `rescue`).
const FEED_COUNT_ID = "feed-count";

function FeedCountBar({ count, filtered, q }: { count: number; filtered: boolean; q?: string }) {
  return (
    <div className="-mx-3 flex items-center justify-between border-y border-[#E4E7F4] bg-[#F6F7FD] px-4 py-2">
      <span
        id={FEED_COUNT_ID}
        tabIndex={-1}
        className="rounded text-[15px] font-semibold text-[#374151] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {count} incident{count === 1 ? "" : "s"} · Newest first
      </span>
      <Link
        href={feedHref(undefined, q)}
        aria-disabled={filtered ? undefined : "true"}
        className="-my-2 inline-flex min-h-11 items-center rounded px-2 text-[15px] font-extrabold text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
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
