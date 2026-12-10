import { Users } from "lucide-react";

/**
 * "Community report": an incident filed by a resident. One component for the
 * feed card, the map popup and the detail page, so the wording and the look
 * can only change together. Neutral grey: not red (SOS only) and not the
 * accent (it isn't a control). The words carry the meaning; the icon is
 * decorative.
 * Behavior: docs/specs/incidents/community-report-label.md
 */
export function CommunityReportLabel({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#F2F2F7] px-2 py-0.5 font-semibold text-[#3A3A3C] ${className}`}
    >
      <Users className="h-3 w-3" aria-hidden="true" />
      Community report
    </span>
  );
}
