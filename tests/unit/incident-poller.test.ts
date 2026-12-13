import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import {
  MAP_INCIDENTS_URL,
  MAP_REFRESH_MS,
  MAP_REFRESH_TIMEOUT_MS,
  startIncidentPoller,
  type PollerEnv,
} from "../../apps/web/app/_components/incident-poller";

// The map's refresh timing: docs/specs/incidents/incident-map.md, "Refresh".
describe("map refresh polling", () => {
  let visible: boolean;
  let visibilityListener: (() => void) | null;
  let fetch: Mock<PollerEnv["fetch"]>;
  let onIncidents: Mock<(incidents: unknown[]) => void>;
  let stop: (() => void) | null;

  const pin = {
    id: "a",
    title: "Fire",
    status: "ACTIVE",
    severity: "HIGH",
    category: "FIRE",
    latitude: 40.7,
    longitude: -74,
    sourceLabel: null,
  };
  const ok = (incidents: unknown = [pin]) => new Response(JSON.stringify({ incidents }), { status: 200 });
  const env = (): PollerEnv => ({
    fetch,
    isVisible: () => visible,
    onVisibilityChange: (listener) => {
      visibilityListener = listener;
      return () => {
        visibilityListener = null;
      };
    },
  });
  const start = () => {
    stop = startIncidentPoller(onIncidents, env());
  };
  const setVisible = async (value: boolean) => {
    visible = value;
    visibilityListener?.();
    await vi.advanceTimersByTimeAsync(0);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    visible = true;
    visibilityListener = null;
    fetch = vi.fn<PollerEnv["fetch"]>(async () => ok());
    onIncidents = vi.fn<(incidents: unknown[]) => void>();
    stop = null;
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    stop?.();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("waits a full interval after the page load, then reads every 15 seconds", async () => {
    start();

    await vi.advanceTimersByTimeAsync(MAP_REFRESH_MS - 1);
    expect(fetch).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(MAP_INCIDENTS_URL, expect.objectContaining({ cache: "no-store" }));
    expect(onIncidents).toHaveBeenCalledWith([pin]);

    await vi.advanceTimersByTimeAsync(MAP_REFRESH_MS * 2);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("makes no request while the tab is hidden, then one straight away on return", async () => {
    start();
    await setVisible(false);

    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(fetch).not.toHaveBeenCalled();

    await setVisible(true);
    expect(fetch).toHaveBeenCalledTimes(1);

    // The next one counts from that read, not from the old schedule.
    await vi.advanceTimersByTimeAsync(MAP_REFRESH_MS - 1);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("never starts a read while the previous one is still in flight", async () => {
    let finish: (response: Response) => void = () => {};
    fetch.mockImplementationOnce(() => new Promise<Response>((resolve) => (finish = resolve)));
    start();

    await vi.advanceTimersByTimeAsync(MAP_REFRESH_MS);
    expect(fetch).toHaveBeenCalledTimes(1);

    // Coming back to the tab mid-read doesn't start a second one.
    await setVisible(false);
    await setVisible(true);
    expect(fetch).toHaveBeenCalledTimes(1);

    finish(ok());
    await vi.advanceTimersByTimeAsync(0);
    expect(onIncidents).toHaveBeenCalledTimes(1);
  });

  it("keeps the current pins after a failed read and tries again next interval", async () => {
    fetch.mockResolvedValueOnce(new Response("{}", { status: 500 }));
    fetch.mockRejectedValueOnce(new TypeError("network down"));
    fetch.mockResolvedValueOnce(new Response(JSON.stringify({ incidents: "nope" }), { status: 200 }));
    start();

    await vi.advanceTimersByTimeAsync(MAP_REFRESH_MS * 3);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(onIncidents).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(MAP_REFRESH_MS);
    expect(onIncidents).toHaveBeenCalledWith([pin]);
  });

  it("treats a read that hangs past the timeout as failed, and carries on", async () => {
    fetch.mockImplementationOnce(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) =>
          init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))
        )
    );
    start();

    await vi.advanceTimersByTimeAsync(MAP_REFRESH_MS + MAP_REFRESH_TIMEOUT_MS);
    expect(onIncidents).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(MAP_REFRESH_MS);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(onIncidents).toHaveBeenCalledWith([pin]);
  });

  it("stops polling for good when the session has ended (401)", async () => {
    fetch.mockResolvedValueOnce(new Response("{}", { status: 401 }));
    start();

    await vi.advanceTimersByTimeAsync(MAP_REFRESH_MS);
    await setVisible(false);
    await setVisible(true);
    await vi.advanceTimersByTimeAsync(MAP_REFRESH_MS * 4);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(onIncidents).not.toHaveBeenCalled();
  });

  it("cancels a read in flight when the map goes away, and delivers nothing", async () => {
    let signal: AbortSignal | undefined;
    let finish: (response: Response) => void = () => {};
    fetch.mockImplementationOnce((_url: string, init: RequestInit) => {
      signal = init.signal ?? undefined;
      return new Promise<Response>((resolve) => (finish = resolve));
    });
    start();
    await vi.advanceTimersByTimeAsync(MAP_REFRESH_MS);

    stop?.();
    finish(ok());
    await vi.advanceTimersByTimeAsync(MAP_REFRESH_MS * 3);

    expect(signal?.aborted).toBe(true);
    expect(onIncidents).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
