import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  getListIncidentsQueryKey,
  getListNearbyIncidentsQueryKey,
  getListNearbySafetyFacilitiesQueryKey,
  useCreateSosAlert,
  useHealthCheck,
  useListIncidents,
  useListNearbyIncidents,
  useListNearbySafetyFacilities,
  useUpdateLocation,
  type Incident,
  type SafetyFacility,
} from "@workspace/api-client-react";
import {
  AlertTriangle,
  ChevronRight,
  Clock3,
  HeartPulse,
  MapPin,
  RefreshCw,
  Shield,
  Siren,
  UserRound,
} from "lucide-react";
import { IncidentMap } from "./IncidentMap";

type SessionUser = {
  id?: string;
  name?: string | null;
  phoneNumber?: string | null;
  image?: string | null;
};

type HomeDashboardProps = {
  user: SessionUser;
  isDark: boolean;
  categoryLabel: (category: string) => string;
  timeAgo: (value?: string) => string;
  onAuthError: (error: unknown) => void;
};

const DASHBOARD_CATEGORIES = [
  { id: "ALL", label: "All" },
  { id: "FIRE", label: "Fire" },
  { id: "CRIME", label: "Crime" },
  { id: "MEDICAL", label: "Medical" },
  { id: "TRAFFIC_HAZARD", label: "Traffic" },
  { id: "SEVERE_WEATHER", label: "Weather" },
  { id: "OTHER", label: "Other" },
];

const severityTone: Record<string, string> = {
  LOW: "severity-low",
  MEDIUM: "severity-medium",
  HIGH: "severity-high",
  CRITICAL: "severity-critical",
};

export function HomeDashboard({
  user,
  isDark,
  categoryLabel,
  timeAgo,
  onAuthError,
}: HomeDashboardProps) {
  const qc = useQueryClient();
  const health = useHealthCheck();
  const facilities = useListNearbySafetyFacilities({
    query: { queryKey: getListNearbySafetyFacilitiesQueryKey() },
  });
  const incidents = useListIncidents(undefined, {
    query: { queryKey: getListIncidentsQueryKey() },
  });

  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const nearbyParams = useMemo(
    () => ({
      ...(coords ?? { latitude: 40.7484, longitude: -73.9857 }),
      radiusInMiles: 10,
      limit: 25,
    }),
    [coords],
  );
  const nearby = useListNearbyIncidents(nearbyParams, {
    query: { queryKey: getListNearbyIncidentsQueryKey(nearbyParams) },
  });

  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sosMessage, setSosMessage] = useState("");
  const [sosSentNotice, setSosSentNotice] = useState(false);

  const listItemRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const locationMutation = useUpdateLocation({
    mutation: {
      onSuccess: () => {
        void qc.invalidateQueries({ queryKey: getListNearbyIncidentsQueryKey() });
        void qc.invalidateQueries({ queryKey: getListNearbySafetyFacilitiesQueryKey() });
      },
    },
  });
  const sos = useCreateSosAlert();

  useEffect(() => {
    onAuthError(incidents.error ?? nearby.error);
  }, [incidents.error, nearby.error, onAuthError]);

  const allIncidents: Incident[] = useMemo(() => {
    const primary = nearby.data?.length ? nearby.data : incidents.data ?? [];
    return primary;
  }, [nearby.data, incidents.data]);

  const filteredIncidents = useMemo(() => {
    if (categoryFilter === "ALL") return allIncidents;
    return allIncidents.filter(
      (inc) => inc.category.toUpperCase() === categoryFilter,
    );
  }, [allIncidents, categoryFilter]);

  // Keep selectedId valid when incident list updates
  useEffect(() => {
    if (filteredIncidents.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !filteredIncidents.some((inc) => inc.id === selectedId)) {
      setSelectedId(filteredIncidents[0].id);
    }
  }, [filteredIncidents, selectedId]);

  const handleSelectFromMarker = useCallback((id: string) => {
    setSelectedId(id);
    const button = listItemRefs.current.get(id);
    if (button) {
      button.scrollIntoView({ behavior: "smooth", block: "nearest" });
      button.focus({ preventScroll: true });
    }
  }, []);

  const handleSelectFromList = useCallback((id: string) => {
    setSelectedId(id);
  }, []);

  function handleListKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (filteredIncidents.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = filteredIncidents[(index + 1) % filteredIncidents.length];
      if (next) {
        setSelectedId(next.id);
        listItemRefs.current.get(next.id)?.focus();
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const prev =
        filteredIncidents[(index - 1 + filteredIncidents.length) % filteredIncidents.length];
      if (prev) {
        setSelectedId(prev.id);
        listItemRefs.current.get(prev.id)?.focus();
      }
    } else if (event.key === "Home") {
      event.preventDefault();
      const first = filteredIncidents[0];
      if (first) {
        setSelectedId(first.id);
        listItemRefs.current.get(first.id)?.focus();
      }
    } else if (event.key === "End") {
      event.preventDefault();
      const last = filteredIncidents[filteredIncidents.length - 1];
      if (last) {
        setSelectedId(last.id);
        listItemRefs.current.get(last.id)?.focus();
      }
    }
  }

  function shareLocation() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const point = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };
        setCoords(point);
        locationMutation.mutate({ data: point });
      },
      () => setCoords(null),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  function sendSos() {
    setSosSentNotice(false);
    sos.mutate(
      {
        data: {
          message: sosMessage || "I need help. Please check in with me.",
          ...(coords ?? {}),
        },
      },
      {
        onSuccess: () => {
          setSosMessage("");
          setSosSentNotice(true);
        },
      },
    );
  }

  function refreshAll() {
    void incidents.refetch();
    void nearby.refetch();
  }

  const isLoading = incidents.isLoading && nearby.isLoading;
  const isError = incidents.isError && nearby.isError;
  const isFetching = incidents.isFetching || nearby.isFetching;
  const facilitiesData: SafetyFacility[] = facilities.data ?? [];

  return (
    <main className="home-dashboard" data-testid="home-dashboard">
      <header className="dashboard-header">
        <div>
          <p className="eyebrow">LIVE SAFETY DASHBOARD</p>
          <h1>
            Good to see you{user.name ? `, ${user.name.split(" ")[0]}` : ""}.
          </h1>
          <p className="lede">
            Track nearby incidents on the map and scan real-time neighborhood alerts.
          </p>
        </div>

        <div className="dashboard-header-meta">
          <div className="location-pill">
            <MapPin size={15} />
            <span>
              {coords
                ? `${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}`
                : "350 5th Ave · New York, NY"}
            </span>
            <button
              type="button"
              className="text-action"
              onClick={shareLocation}
              disabled={locationMutation.isPending}
              data-testid="button-update-location"
            >
              {locationMutation.isPending ? "Saving…" : "Update"}
            </button>
          </div>

          <div
            className={`health-pill ${health.data?.status === "ok" ? "health-ok" : ""}`}
            data-testid="status-health"
          >
            <span />
            {health.isLoading ? "Checking" : health.data?.status === "ok" ? "Live" : "SafeWatch"}
          </div>
        </div>
      </header>

      {locationMutation.isError && (
        <p className="inline-error" role="alert">
          Couldn't save your location. Try again.
        </p>
      )}

      {/* Dual Map + Scrollable Incident List Layout */}
      <section className="dashboard-dual" aria-label="Nearby incidents map and list">
        <IncidentMap
          incidents={filteredIncidents}
          facilities={facilitiesData}
          userCoords={coords}
          selectedId={selectedId}
          onSelectMarker={handleSelectFromMarker}
          isDark={isDark}
          categoryLabel={categoryLabel}
          timeAgo={timeAgo}
        />

        <aside
          className="list-pane"
          aria-label="Nearby safety incidents"
          data-testid="dashboard-incident-list-pane"
        >
          <div className="list-pane-header">
            <div>
              <p className="eyebrow">AROUND YOU</p>
              <h2>
                Active incidents{" "}
                <span className="count-badge" data-testid="incident-count">
                  {filteredIncidents.length}
                </span>
              </h2>
            </div>
            <div className="list-pane-actions">
              <button
                type="button"
                className="icon-button"
                aria-label="Refresh incidents"
                onClick={refreshAll}
                disabled={isFetching}
                data-testid="button-refresh-dashboard"
              >
                <RefreshCw size={16} className={isFetching ? "spin" : ""} />
              </button>
              <Link href="/incident_feed" className="text-action" data-testid="link-all-incidents">
                Full feed <ChevronRight size={15} />
              </Link>
            </div>
          </div>

          <div
            className="category-filter dashboard-category-filter"
            role="tablist"
            aria-label="Filter incidents by category"
          >
            {DASHBOARD_CATEGORIES.map((item) => {
              const active = categoryFilter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`category-chip ${active ? "selected" : ""}`}
                  onClick={() => setCategoryFilter(item.id)}
                  data-testid={`dashboard-filter-${item.id.toLowerCase()}`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div
            className="list-scroll"
            role="region"
            aria-label="Scrollable incident summaries"
            data-testid="dashboard-incident-scroll"
          >
            {isLoading ? (
              <div className="glass-card loading-card" aria-busy="true" data-testid="status-loading">
                <span className="sr-only">Loading nearby incidents</span>
                <div className="skeleton skeleton-title" />
                <div className="skeleton" />
                <div className="skeleton skeleton-short" />
              </div>
            ) : isError ? (
              <div role="alert" className="empty-card error-card" data-testid="status-error">
                <p>We couldn't load nearby incidents right now.</p>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={refreshAll}
                  data-testid="button-retry"
                >
                  Try again
                </button>
              </div>
            ) : filteredIncidents.length === 0 ? (
              <div className="empty-card" data-testid="empty-state">
                <div className="empty-icon">
                  <Shield size={22} />
                </div>
                <strong>All clear right now</strong>
                <p>
                  {categoryFilter === "ALL"
                    ? "No active incidents are being reported nearby."
                    : `No active ${categoryLabel(categoryFilter)} incidents nearby.`}
                </p>
              </div>
            ) : (
              <ul className="dashboard-incident-list" role="listbox" aria-label="Incident reports">
                {filteredIncidents.map((incident, idx) => {
                  const isSelected = incident.id === selectedId;
                  return (
                    <li key={incident.id} role="option" aria-selected={isSelected}>
                      <button
                        type="button"
                        ref={(el) => {
                          if (el) listItemRefs.current.set(incident.id, el);
                          else listItemRefs.current.delete(incident.id);
                        }}
                        className={`incident-row dashboard-incident-btn ${isSelected ? "is-selected" : ""}`}
                        aria-current={isSelected ? "true" : undefined}
                        onClick={() => handleSelectFromList(incident.id)}
                        onKeyDown={(e) => handleListKeyDown(e, idx)}
                        data-testid={`dashboard-incident-${incident.id}`}
                      >
                        <div className={`category-disc marker-index-badge ${severityTone[incident.severity.toUpperCase()] ?? "severity-low"}`}>
                          <span>{idx + 1}</span>
                        </div>
                        <div className="incident-row-body">
                          <div className="incident-meta">
                            <span>
                              <i /> Live · {categoryLabel(incident.category)}
                            </span>
                            <b className={severityTone[incident.severity.toUpperCase()] ?? "severity-low"}>
                              {incident.severity}
                            </b>
                          </div>
                          <h3>{incident.title}</h3>
                          <p>{incident.address || "Location coordinates available on map"}</p>
                          {isSelected && incident.description && (
                            <p className="incident-summary-expanded">{incident.description}</p>
                          )}
                          <div className="incident-row-footer">
                            <small>
                              <Clock3 size={12} /> {timeAgo(incident.createdAt)}
                            </small>
                            {isSelected && (
                              <Link
                                href={`/incident_feed/${incident.id}`}
                                className="inline-detail-link"
                                onClick={(e) => e.stopPropagation()}
                                data-testid={`link-incident-detail-${incident.id}`}
                              >
                                Details <ChevronRight size={13} />
                              </Link>
                            )}
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>
      </section>

      {/* Secondary Support Row: SOS + Nearby Safety Facilities */}
      <section className="dashboard-support-grid" aria-label="Emergency support and nearby facilities">
        <div className="sos-panel">
          <div className="sos-heading">
            <div className="sos-icon">
              <Siren size={19} />
            </div>
            <div>
              <h2>Need urgent help?</h2>
              <p>Send a live alert with your location to your emergency contacts.</p>
            </div>
          </div>
          <label className="sr-only" htmlFor="sos-message">
            Message for your contacts
          </label>
          <input
            id="sos-message"
            className="field sos-input"
            placeholder="Add a note (optional)"
            value={sosMessage}
            onChange={(e) => setSosMessage(e.target.value)}
            data-testid="input-sos-message"
          />
          <button
            type="button"
            className="sos-action"
            onClick={sendSos}
            disabled={sos.isPending}
            data-testid="button-send-sos"
          >
            <Siren size={17} />
            {sos.isPending ? "Sending alert…" : "Send SOS alert"}
          </button>
          {sosSentNotice && (
            <p className="location-saved" role="status">
              Your SOS alert was sent to your emergency contacts.
            </p>
          )}
          {sos.isError && (
            <p className="sos-error" role="alert">
              Your alert couldn't be sent. Make sure you have at least one emergency contact added.
            </p>
          )}
        </div>

        <div className="facility-strip">
          <div className="facility-heading">
            <div className="facility-mark">
              <HeartPulse size={19} />
            </div>
            <div>
              <h2>Nearby safety facilities</h2>
              <p>Places to go when you need support.</p>
            </div>
          </div>
          {facilities.isLoading ? (
            <div className="skeleton skeleton-line" />
          ) : facilities.isError ? (
            <p className="muted-text">Facilities are unavailable right now.</p>
          ) : facilitiesData.length ? (
            <div className="facility-list">
              {facilitiesData.slice(0, 4).map((f, i) => (
                <div key={f.id ?? i} className="facility-row">
                  <span>{f.name || "Safety facility"}</span>
                  <small>{f.kind || "Nearby support"}</small>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted-text">No nearby facilities to show yet.</p>
          )}
        </div>
      </section>

      <Link href="/signup" className="profile-link" data-testid="link-complete-profile">
        <UserRound size={17} /> Review your safety profile <ChevronRight size={16} />
      </Link>
    </main>
  );
}
