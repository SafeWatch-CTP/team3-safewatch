import Link from "next/link";

// The app's own 404, so a missing page or a notFound() (an incident that
// doesn't exist or isn't yours) keeps the shell: a <main>, one <h1>, the
// "· SafeWatch" title and the nav. docs/specs/design-system.md.
export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-lg flex-col justify-center gap-4">
      <div className="space-y-3 rounded-lg border border-border bg-panel p-6">
        <h1 className="text-lg font-semibold text-fg">Page not found</h1>
        <p className="text-sm text-muted">
          This page doesn&apos;t exist, or it isn&apos;t yours to see.
        </p>
        <Link
          href="/"
          className="inline-flex min-h-11 items-center rounded bg-accent px-4 text-sm font-medium text-white hover:bg-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Go to the map
        </Link>
      </div>
    </main>
  );
}
