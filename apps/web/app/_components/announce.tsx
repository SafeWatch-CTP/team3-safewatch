"use client";

import { useEffect, useState } from "react";

/**
 * A polite status line for screen readers. It mounts empty and takes its
 * text after mount: a live region that arrives already holding its text is
 * often not read, which is what happens when a filter swaps in a new list.
 * docs/specs/design-system.md, "Interaction standards".
 */
export function Announce({ text }: { text: string }) {
  const [said, setSaid] = useState("");
  useEffect(() => setSaid(text), [text]);
  return (
    <p role="status" className="sr-only">
      {said}
    </p>
  );
}
