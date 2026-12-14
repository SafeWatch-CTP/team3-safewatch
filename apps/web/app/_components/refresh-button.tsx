"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

// Re-runs the page's server reads. Ignores presses while the refresh is in
// flight, so repeated clicks don't stack requests; aria-disabled rather than
// disabled keeps the focus it has, and the label change is announced.
export function RefreshButton({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      onClick={() => {
        if (!pending) startTransition(() => router.refresh());
      }}
      aria-disabled={pending || undefined}
      className="min-h-11 rounded-full bg-accent px-4 text-sm font-medium text-white hover:bg-accent-strong aria-disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <span aria-live="polite">{pending ? pendingLabel : label}</span>
    </button>
  );
}
