"use client";

import { useRouter } from "next/navigation";
import { Component, createRef, startTransition, type ReactNode } from "react";

// error.tsx covers a whole route; this covers one section, so a failed read
// replaces only that section with a retry card and the rest of the page stays
// usable. Server Component errors thrown inside it land here.
export function SectionErrorBoundary({ title, children }: { title: string; children: ReactNode }) {
  const router = useRouter();

  // Refresh and reset in one transition, as Next's own error.tsx does:
  // resetting alone would re-render the payload that already failed.
  const retry = (reset: () => void) =>
    startTransition(() => {
      router.refresh();
      reset();
    });

  return (
    <Boundary title={title} onRetry={retry}>
      {children}
    </Boundary>
  );
}

type BoundaryProps = {
  title: string;
  onRetry: (reset: () => void) => void;
  children: ReactNode;
};

// "Try again" leaves with the card it sits on. The wrapper is on the page in
// both states, so it can take focus once the card has gone and hold whatever
// replaced it: the section's skeleton, then the section (design-system.md,
// "A control that removes itself hands focus on").
class Boundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };
  private section = createRef<HTMLDivElement>();
  private retrying = false;

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(_: BoundaryProps, previous: { failed: boolean }) {
    if (previous.failed && !this.state.failed && this.retrying) {
      this.retrying = false;
      this.section.current?.focus();
    }
  }

  render() {
    return (
      <div
        ref={this.section}
        tabIndex={-1}
        className="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {this.state.failed ? this.card() : this.props.children}
      </div>
    );
  }

  private card() {
    // No error details: in production they're redacted, and raw errors never
    // reach the user (docs/specs/web.md).
    return (
      <div role="alert" className="space-y-3 rounded-lg border border-border bg-panel p-6">
        <p className="font-semibold text-fg">Couldn&apos;t load {this.props.title}.</p>
        <p className="text-sm text-muted">Check your connection, then try again.</p>
        <button
          type="button"
          onClick={() => {
            this.retrying = true;
            this.props.onRetry(() => this.setState({ failed: false }));
          }}
          className="min-h-11 rounded bg-accent px-4 text-sm font-medium text-white hover:bg-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Try again
        </button>
      </div>
    );
  }
}
