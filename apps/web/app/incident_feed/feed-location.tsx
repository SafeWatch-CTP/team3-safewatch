"use client";

import { useEffect, useState } from "react";
import {
  browserStorage,
  labelForPoint,
  loadRecentAddresses,
} from "../_components/recent-addresses";

/**
 * The feed header's location pill: the place this user saved, or that none is
 * saved. The server keeps only coordinates, so the words come from this
 * browser's recent-address list when the point matches one; otherwise the pill
 * says "Your saved location". The link goes to the map, whose location bar
 * owns setting it. Behavior: docs/specs/incidents/incident-feed.md.
 */
export function FeedLocation({
  userId,
  saved,
}: {
  userId: string;
  saved: { latitude: number; longitude: number } | null;
}) {
  const [label, setLabel] = useState<string | null>(null);

  // Read after mount: the server render has no localStorage.
  useEffect(() => {
    setLabel(saved ? labelForPoint(loadRecentAddresses(browserStorage(), userId), saved) : null);
  }, [userId, saved]);

  return (
    <div className="mt-3 inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/70 bg-surface/70 px-3 py-1.5">
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        className="shrink-0 text-accent"
        aria-hidden="true"
      >
        <path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Z" />
        <circle cx="12" cy="10" r="2.4" />
      </svg>
      <span className="min-w-0 truncate text-xs font-semibold text-fg">
        {saved ? (label ?? "Your saved location") : "No location saved"}
      </span>
      <a
        href="/"
        className="-my-3 ml-1 inline-flex min-h-11 shrink-0 items-center px-1 text-[11px] font-bold text-accent underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {saved ? "Change" : "Set location"}
      </a>
    </div>
  );
}
