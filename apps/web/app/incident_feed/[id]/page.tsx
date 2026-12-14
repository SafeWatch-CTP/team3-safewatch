/**
 * INCIDENT DETAIL
 * URL: /incident_feed/[id][?category=FIRE]
 *
 * One incident with its timeline. The id is validated before the database is
 * touched; a malformed or unknown id is a 404. Alerts are never read.
 * The optional category only decides where the back link goes.
 * A resident report also carries Still there / Not there.
 * Behavior: docs/specs/incidents/incident-feed.md,
 * docs/specs/incidents/still-there.md
 */

import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Clock, MapPin, Navigation } from "lucide-react";
import {
  GetIncidentByIdSchema,
  IncidentFeedSearchSchema,
  ListRecentIncidentsSchema,
  getIncidentDetail,
} from "@project/domain";
import { CategoryGlyph } from "../../_components/category-glyph";
import { CommunityReportLabel } from "../../_components/community-report-label";
import { categoryLabel, SEVERITY_LABELS, STATUS_LABELS } from "../labels";
import { RelativeTime } from "../relative-time-label";
import { DistanceTile } from "../distance-tile";
import { requireSignedIn } from "../require-signed-in";
import { SectionErrorBoundary } from "../../_components/section-error-boundary";
import { StillThereSection, StillThereSkeleton } from "../still-there-section";
import { feedHref } from "../categories/mapping";

export const dynamic = "force-dynamic";

/** "W 42 St & 7 Ave, MANHATTAN" -> street "W 42 St & 7 Ave", area "Manhattan" */
function splitAddress(address: string | null | undefined) {
  if (!address) return { street: "", area: "" };
  const [street, ...rest] = address.split(",").map((part) => part.trim());
  const area = (rest[0] ?? "")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
  return { street: street ?? "", area };
}

const sectionLabel = "text-xs font-semibold uppercase tracking-wider text-muted";

export const metadata = { title: "Incident details" };

export default async function IncidentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ category?: string | string[]; q?: string | string[] }>;
}) {
  const userId = await requireSignedIn();

  const parsed = GetIncidentByIdSchema.safeParse(await params);
  if (!parsed.success) notFound();

  const incident = await getIncidentDetail(parsed.data.id);
  if (!incident) notFound();

  const search = await searchParams;
  const { category } = ListRecentIncidentsSchema.parse(search);
  const parsedSearch = IncidentFeedSearchSchema.safeParse(search.q);
  const backHref = feedHref(category, parsedSearch.success ? parsedSearch.data : undefined);

  const { street, area } = splitAddress(incident.address);
  const directionsHref = incident.address
    ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(incident.address)}`
    : null;

  // the query returns updates oldest first; the page shows the newest on top
  const updates = [...incident.updates].reverse();

  // Official incidents follow their sources and take no answers. reporterId
  // becomes a boolean here and never reaches the browser.
  const isResidentReport = incident.isCommunityReport;
  const isReporter = incident.reporterId !== null && incident.reporterId === userId;

  return (
    <main className="min-h-dvh bg-surface px-2 pt-2 pb-6 md:mx-auto md:max-w-3xl">
      <div className="-mx-2 min-h-[calc(100dvh-10.5rem)] rounded-3xl border border-border bg-surface p-4 shadow-[0_8px_32px_rgba(15,23,42,0.07)]">
        {/* top bar */}
        <Link
          href={backHref}
          aria-label="Back to feed"
          className="grid size-11 place-items-center rounded-full border border-border bg-surface text-fg shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </Link>
        {!parsedSearch.success && (
          <p role="alert" className="mt-2 text-sm text-red-700">The search query in this link is invalid.</p>
        )}

        <header className="mt-5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-accent-deep">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-accent/15">
              <CategoryGlyph category={incident.category} />
            </span>
            {categoryLabel(incident.category)}
          </div>
          <h1 className="mt-2 font-display text-2xl font-extrabold leading-tight tracking-tight text-fg">
            {incident.title}
          </h1>
          <div className="mt-3 flex flex-wrap gap-2 text-xs font-semibold">
            <span className="rounded-full bg-accent px-2.5 py-1 text-white">
              {SEVERITY_LABELS[incident.severity] ?? incident.severity} severity
            </span>
            <span className="flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-fg">
              <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden />
              {STATUS_LABELS[incident.status] ?? incident.status}
            </span>
            {incident.sourceLabel && (
              <span className="rounded-full bg-muted/10 px-2.5 py-1 text-fg">{incident.sourceLabel}</span>
            )}
            {incident.isCommunityReport && <CommunityReportLabel className="text-xs" />}
          </div>
        </header>

        {/* address card */}
        <div className="mt-5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border border-border bg-surface p-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent-deep">
              <MapPin className="h-4 w-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-fg">
                {street || "Location unavailable"}
              </p>
              {area && <p className="truncate text-xs text-muted">{area}</p>}
            </div>
          </div>
          {directionsHref && (
            <a
              href={directionsHref}
              target="_blank"
              rel="noreferrer"
              aria-label="Go: directions in Google Maps, opens in a new tab"
              className="flex min-h-11 shrink-0 items-center gap-1 rounded-full bg-fg px-4 text-xs font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <Navigation className="h-3.5 w-3.5" aria-hidden /> Go
            </a>
          )}
        </div>

        {/* reported / distance */}
        <div className="mt-2 grid grid-cols-2 gap-2">
          <div className="rounded-2xl border border-border bg-surface p-3">
            <Clock className="h-4 w-4 text-muted" aria-hidden />
            <p className="mt-1.5 text-sm font-semibold text-fg">
              <RelativeTime iso={incident.createdAt.toISOString()} />
            </p>
            <p className="text-xs text-muted">Reported</p>
          </div>
          <DistanceTile latitude={incident.latitude} longitude={incident.longitude} />
        </div>

        {/* The brief restates the description, so showing both prints the same
            event twice. The description stays on an incident with no brief,
            which is where it is the only narrative there is. */}
        {incident.description && !incident.aiBrief && (
          <section aria-labelledby="incident-description" className="mt-7">
            <h2 id="incident-description" className={sectionLabel}>Details</h2>
            <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-fg/85">
              {incident.description}
            </p>
          </section>
        )}

        {incident.aiBrief && (
          <section aria-labelledby="incident-ai-brief" className="mt-7">
            <h2 id="incident-ai-brief" className={sectionLabel}>AI brief</h2>
            <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-fg/85">
              {incident.aiBrief}
            </p>
            {/* The brief reflects the reports as of this time, and is not
                regenerated when a later update arrives. */}
            {incident.aiBriefAt && (
              <p className="mt-1.5 text-xs text-muted">
                Written <RelativeTime iso={incident.aiBriefAt.toISOString()} />
              </p>
            )}
          </section>
        )}

        {isResidentReport && (
          <div className="mt-7">
            <SectionErrorBoundary title="whether it's still there">
              <Suspense fallback={<StillThereSkeleton />}>
                <StillThereSection incidentId={incident.id} userId={userId} isReporter={isReporter} />
              </Suspense>
            </SectionErrorBoundary>
          </div>
        )}

        <section aria-labelledby="incident-timeline" className="mt-7">
          <h2 id="incident-timeline" className={sectionLabel}>Updates</h2>
          {updates.length === 0 ? (
            <p className="mt-2 text-sm text-muted">No updates yet.</p>
          ) : (
            <ol className="mt-3 border-l-2 border-accent/20 pl-5">
              {updates.map((update, i) => (
                <li key={update.id} className="relative pb-5 last:pb-0">
                  <span
                    aria-hidden
                    className={`absolute -left-[27px] top-1 h-3 w-3 rounded-full ring-4 ring-surface ${i === 0 ? "bg-accent" : "bg-muted/40"}`}
                  />
                  <p className="text-xs text-muted">
                    <RelativeTime iso={update.createdAt.toISOString()} />
                  </p>
                  <p className="mt-0.5 whitespace-pre-line text-sm text-fg">{update.message}</p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </main>
  );
}