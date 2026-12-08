// The map and the feed share one read, so they load, fail and retry together.
// page.tsx wraps this in a Suspense boundary (skeleton) and a
// SectionErrorBoundary (retry card). States: docs/specs/incidents/incident-map.md.
import { listRecentIncidents } from "@project/domain";
import { IncidentMapSection } from "./incident-map-section";
import { MAP_HEIGHT_CLASS, incidentAnchorId } from "./incident-map-model";
import { RefreshButton } from "./refresh-button";

export async function IncidentFeed({ listId }: { listId: string }) {
  const incidents = await listRecentIncidents();

  // Only what the map shows crosses to the client.
  const mapIncidents = incidents.map(
    ({ id, title, severity, category, address, latitude, longitude }) => ({
      id,
      title,
      severity,
      category,
      address,
      latitude,
      longitude,
    })
  );

  return (
    // Stacked on phones and tablets; from lg the map takes three fifths on the
    // left and the list two (docs/specs/design-system.md, "The page shell").
    // Not sticky: the services panel under the map can outgrow the viewport.
    // DOM order is unchanged, so Tab order is too.
    <div className={FEED_GRID_CLASS}>
      <IncidentMapSection incidents={mapIncidents} listId={listId} />

      {/* tabIndex -1: the skip link moves focus here. */}
      <section
        id={listId}
        tabIndex={-1}
        aria-labelledby="incident-list-heading"
        className="rounded-lg border border-border bg-panel p-6 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 id="incident-list-heading" className="text-lg font-semibold">
            Latest safety feed
          </h2>
          <a href="/api/health" className="text-sm text-accent-deep underline">
            Health check
          </a>
        </div>

        <div className="space-y-3">
          {incidents.length === 0 ? (
            <div className="space-y-3 rounded border border-dashed border-border bg-surface p-6 text-center">
              <p className="text-muted">No active incidents right now.</p>
              <RefreshButton label="Check again" pendingLabel="Checking…" />
            </div>
          ) : (
            incidents.map((incident) => (
              // A map popup's "Show in list" link targets this incident card.
              <a
                key={incident.id}
                id={incidentAnchorId(incident.id)}
                href={`/incident_feed/${incident.id}`}
                className="block rounded border border-border bg-surface p-4 text-fg no-underline shadow-sm focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <div className="mb-2 flex items-center justify-between gap-4">
                  <h3 className="font-semibold">{incident.title}</h3>
                  <span className="rounded-full bg-tint px-2 py-1 text-xs font-medium text-accent-deep">
                    {incident.severity}
                  </span>
                </div>
                <div className="text-sm text-muted">
                  <p>{incident.category}</p>
                  <p>{incident.address ?? "Location unavailable"}</p>
                  <p>{new Date(incident.createdAt).toLocaleString()}</p>
                </div>
              </a>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

const FEED_GRID_CLASS =
  "space-y-8 lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start lg:gap-8 lg:space-y-0";

// Same footprint as the map and three feed cards, so nothing jumps when the
// data arrives.
export function IncidentFeedSkeleton() {
  return (
    <div aria-busy="true" className={FEED_GRID_CLASS}>
      <p role="status" className="sr-only">
        Loading incidents…
      </p>
      <div aria-hidden="true" className="space-y-3">
        <div className="h-6 w-40 animate-pulse rounded bg-panel" />
        <div className="h-4 w-72 max-w-full animate-pulse rounded bg-panel" />
        <div className={`${MAP_HEIGHT_CLASS} animate-pulse rounded-lg bg-panel`} />
      </div>
      <div aria-hidden="true" className="space-y-3 rounded-lg border border-border bg-panel p-6">
        <div className="mb-4 h-6 w-48 animate-pulse rounded bg-surface" />
        {[0, 1, 2].map((row) => (
          <div key={row} className="h-24 animate-pulse rounded border border-border bg-surface" />
        ))}
      </div>
    </div>
  );
}
