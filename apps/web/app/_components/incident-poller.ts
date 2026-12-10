// Re-reads the map's incidents while the tab is visible:
// docs/specs/incidents/incident-map.md, "Refresh". Plain TypeScript with its
// browser seams passed in, so the timing rules run under fake timers in tests.
import { isMapIncidentList, type MapIncident } from "./incident-map-model";

export const MAP_REFRESH_MS = 15_000;
// A read that takes longer than this is a failed read; the next one is due anyway.
export const MAP_REFRESH_TIMEOUT_MS = 10_000;
export const MAP_INCIDENTS_URL = "/api/v1/incidents";

export interface PollerEnv {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  isVisible: () => boolean;
  /** Subscribes to tab visibility changes; returns the unsubscribe. */
  onVisibilityChange: (listener: () => void) => () => void;
}

export function browserPollerEnv(): PollerEnv {
  return {
    fetch: (url, init) => fetch(url, init),
    isVisible: () => document.visibilityState === "visible",
    onVisibilityChange: (listener) => {
      document.addEventListener("visibilitychange", listener);
      return () => document.removeEventListener("visibilitychange", listener);
    },
  };
}

/**
 * Starts polling. The page load is the first read, so the first request
 * waits a full interval. Hidden: no requests. Visible again: one read
 * straight away, then every interval from that read. Never two reads at
 * once. A failed read keeps the current pins and waits for the next
 * interval; a 401 stops polling. Returns `stop`, which also cancels a read
 * in flight.
 */
export function startIncidentPoller(
  onIncidents: (incidents: MapIncident[]) => void,
  env: PollerEnv,
  intervalMs = MAP_REFRESH_MS
): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: AbortController | null = null;

  const schedule = () => {
    clearTimeout(timer);
    timer = undefined;
    if (!stopped && env.isVisible()) timer = setTimeout(read, intervalMs);
  };

  async function read() {
    if (stopped || inFlight || !env.isVisible()) return;
    const controller = new AbortController();
    inFlight = controller;
    const timeout = setTimeout(() => controller.abort(), MAP_REFRESH_TIMEOUT_MS);
    try {
      const response = await env.fetch(MAP_INCIDENTS_URL, { cache: "no-store", signal: controller.signal });
      if (response.status === 401) {
        stop(); // the session ended; the pins stay until a reload
        return;
      }
      if (!response.ok) throw new Error(`map refresh failed with status ${response.status}`);
      const body: unknown = await response.json();
      const incidents = (body as { incidents?: unknown } | null)?.incidents;
      if (!isMapIncidentList(incidents)) throw new Error("map refresh returned an invalid response");
      if (!stopped) onIncidents(incidents);
    } catch (error) {
      // Silent by design: the pins on screen were right at the last read.
      if (!stopped) console.warn("map-refresh-failed", String(error));
    } finally {
      clearTimeout(timeout);
      if (inFlight === controller) inFlight = null;
      schedule();
    }
  }

  const unsubscribe = env.onVisibilityChange(() => {
    if (env.isVisible()) void read();
    else {
      clearTimeout(timer);
      timer = undefined;
    }
  });

  function stop() {
    stopped = true;
    clearTimeout(timer);
    inFlight?.abort();
    inFlight = null;
    unsubscribe();
  }

  schedule();
  return stop;
}
