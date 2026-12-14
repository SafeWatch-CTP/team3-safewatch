"use client";

import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";

const REFRESH_MS = 60_000;

// Re-reads the feed every minute while the browser tab is visible, and on
// demand. router.refresh() inside a transition keeps the current list on
// screen until the new one arrives, so there is no spinner flash and the
// selected category (in the URL) is untouched.
export function FeedRefresh() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") startTransition(() => router.refresh());
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [router]);

   return (
    <button
      type="button"
      aria-label={pending ? "Refreshing feed" : "Refresh feed"}
      // aria-disabled, not disabled: a disabled button drops the focus it
      // has, and this one is pressed while focused (design-system.md).
      onClick={() => {
        if (!pending) startTransition(() => router.refresh());
      }}
      aria-disabled={pending || undefined}
      className="flex size-11 shrink-0 items-center justify-center rounded-[13px] border border-[#E8E8ED] bg-white text-[#3B5BDB] shadow-[0_2px_6px_rgba(16,24,64,0.08)] transition hover:bg-[#F4F6FF] active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B5BDB] aria-disabled:opacity-60"
    >
      <svg
        width="19" height="19" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"
        className={pending ? "animate-spin" : ""} aria-hidden="true"
      >
        <path d="M20 12a8 8 0 1 1-2.34-5.66" />
        <path d="M20 4v4h-4" />
      </svg>
    </button>
  );
}

// The filters are the category chips below the search; this takes focus to
// the selected one (or the first), which also scrolls the grid into view.
function focusChip() {
  const grid = document.getElementById(CATEGORY_FILTER_ID);
  const chip =
    grid?.querySelector<HTMLElement>('[aria-current="true"], [aria-pressed="true"]') ??
    grid?.querySelector<HTMLElement>("a, button");
  chip?.focus();
  return Boolean(chip);
}

// The chips stream in after the header, so a press before they arrive waits
// for them, unless the user moves focus elsewhere first or they never come.
const CHIP_WAIT_MS = 10_000;

function focusCategoryFilter(event: React.MouseEvent<HTMLButtonElement>) {
  if (focusChip()) return;
  const button = event.currentTarget;
  const observer = new MutationObserver(() => {
    const active = document.activeElement;
    const movedOn = active && active !== button && active !== document.body;
    if (movedOn || focusChip()) stop();
  });
  const timer = setTimeout(() => stop(), CHIP_WAIT_MS);
  function stop() {
    observer.disconnect();
    clearTimeout(timer);
  }
  observer.observe(document.body, { childList: true, subtree: true });
}

export const CATEGORY_FILTER_ID = "category-filter";

export function FeedFilterButton() {
  return (
    <button
      type="button"
      aria-label="Filters"
      aria-controls={CATEGORY_FILTER_ID}
      onClick={focusCategoryFilter}
      className="flex size-11 shrink-0 items-center justify-center rounded-[13px] border border-[#E8E8ED] bg-white text-[#1A1A1C] shadow-[0_2px_6px_rgba(16,24,64,0.08)] transition hover:bg-[#F2F2F7] active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1A1A1C]"
    >
      <svg
        width="19" height="19" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"
      >
        <path d="M4 7h16" />
        <path d="M7 12h10" />
        <path d="M10 17h4" />
      </svg>
    </button>
  );
}
