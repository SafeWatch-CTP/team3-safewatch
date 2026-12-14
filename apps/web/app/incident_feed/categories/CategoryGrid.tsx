"use client";

// The category filter: a 3x3 grid of chips, one per IncidentCategory plus "All".
// Each chip is a link carrying the choice in the URL, so the selection survives a
// reload and a 60-second refresh (docs/specs/incidents/incident-feed.md).
//
// The auto-fit step lives here rather than in each chip: whichever label is
// tightest sets the step for all of them, so every chip reads at one size
// instead of the grid stepping down a word at a time.
import { useEffect, useState } from "react";
import CategoryButton from "./CategoryButton";
import { CATEGORY_BY_ID } from "./categories";
import { categoryHref, dbCategoryOf, GRID_ORDER } from "./mapping";
import { CATEGORY_FILTER_ID } from "../feed-refresh";

export default function CategoryGrid({
  counts,
  current,
  q,
}: {
  counts: Record<string, number>;
  /** The selected IncidentCategory from the URL, or undefined for "All". */
  current?: string;
  q?: string;
}) {
  const [level, setLevel] = useState(0);
  const ids = GRID_ORDER.filter((id) => CATEGORY_BY_ID[id]);

  // A width change can make room again, so the grid re-measures from step 0.
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const reset = () => setLevel(0);
    window.addEventListener("resize", reset);
    return () => window.removeEventListener("resize", reset);
  }, []);

  // Only ever steps down, so two chips reporting in the same pass cannot loop.
  const onOverflow = (next: number) => setLevel((cur) => (next > cur ? next : cur));

  return (
    <div id={CATEGORY_FILTER_ID} role="group" aria-label="Filter by category" className="grid grid-cols-3 gap-2.5">
      {ids.map((id) => (
        <CategoryButton
          key={id}
          category={id}
          count={counts[id] ?? 0}
          href={categoryHref(id, q)}
          selected={dbCategoryOf(id) === current}
          level={level}
          onOverflow={onOverflow}
        />
      ))}
    </div>
  );
}

// Same footprint as the grid, so the chips do not jump in when the counts arrive.
export function CategoryGridSkeleton() {
  return (
    <div aria-hidden="true" className="grid grid-cols-3 gap-2.5">
      {Array.from({ length: GRID_ORDER.length }, (_, i) => (
        <div key={i} className="h-[44px] animate-pulse rounded-[15px] bg-white/60" />
      ))}
    </div>
  );
}
