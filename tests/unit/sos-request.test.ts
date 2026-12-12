import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getActiveSos,
  postSosAlert,
  resolveSos,
} from "../../apps/web/app/_components/sos-request";

const COORDS = { latitude: 40.7128, longitude: -74.006 } as const;

function stubFetch(impl: (url: string, init: RequestInit) => Promise<Response>) {
  const fetchMock = vi.fn(impl);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

// The dial's one call to the route: docs/specs/alerts/sos-button.md
describe("postSosAlert", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts the coordinates as JSON and counts the contacts that were logged", async () => {
    const fetchMock = stubFetch(async () =>
      Response.json({ id: "alert_1", logs: [{ id: "l1" }, { id: "l2" }] }, { status: 201 })
    );

    await expect(postSosAlert(COORDS)).resolves.toEqual({
      ok: true,
      alertId: "alert_1",
      contactCount: 2,
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/alerts");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual(COORDS);
  });

  it("reads an active SOS as a state to resolve, not a failure to retry", async () => {
    stubFetch(async () =>
      Response.json({ error: { code: "SOS_ALREADY_ACTIVE", message: "server copy" } }, { status: 409 })
    );

    const result = await postSosAlert(COORDS);

    expect(result).toEqual({
      ok: false,
      alreadyActive: true,
      message: "An SOS is already active.",
    });
  });

  it("tells a user with no contacts to add one", async () => {
    stubFetch(async () =>
      Response.json({ error: { code: "NO_EMERGENCY_CONTACTS", message: "server copy" } }, { status: 409 })
    );

    const result = await postSosAlert(COORDS);

    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ alreadyActive: false });
    expect("message" in result && result.message).toContain("Add an emergency contact");
  });

  it("passes any other error's message through, since the route never leaks a raw one", async () => {
    stubFetch(async () =>
      Response.json({ error: { code: "UNAUTHORIZED", message: "Authentication is required." } }, { status: 401 })
    );

    await expect(postSosAlert(COORDS)).resolves.toEqual({
      ok: false,
      alreadyActive: false,
      message: "Authentication is required.",
    });
  });

  it("falls back to a usable sentence when the body is not the error shape", async () => {
    stubFetch(async () => new Response("<html>502</html>", { status: 502 }));

    const result = await postSosAlert(COORDS);

    expect(result.ok).toBe(false);
    expect("message" in result && result.message).toContain("911");
  });

  it("resolves instead of hanging when the request never answers", async () => {
    stubFetch(async () => {
      throw new DOMException("timed out", "TimeoutError");
    });

    const result = await postSosAlert(COORDS, 5);

    expect(result.ok).toBe(false);
    expect("message" in result && result.message).toContain("took too long");
  });

  it("resolves when the network is gone", async () => {
    stubFetch(async () => {
      throw new TypeError("Failed to fetch");
    });

    const result = await postSosAlert(COORDS);

    expect(result.ok).toBe(false);
    expect("message" in result && result.message).toContain("Couldn't reach the server");
  });

  it("counts zero contacts rather than throwing when the response carries no logs", async () => {
    stubFetch(async () => Response.json({ id: "alert_1" }, { status: 201 }));

    await expect(postSosAlert(COORDS)).resolves.toEqual({
      ok: true,
      alertId: "alert_1",
      contactCount: 0,
    });
  });

  it("treats a 201 with no alert id as a failure, since there would be nothing to resolve", async () => {
    stubFetch(async () => Response.json({ logs: [{ id: "l1" }] }, { status: 201 }));

    expect((await postSosAlert(COORDS)).ok).toBe(false);
  });
});

// The dial's question on open: docs/specs/alerts/sos-resolve.md
describe("getActiveSos", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns the active SOS when there is one", async () => {
    const alert = { id: "alert_1", body: "SOS triggered", createdAt: "2026-12-11T00:00:00.000Z" };
    const fetchMock = stubFetch(async () => Response.json({ alert }));

    await expect(getActiveSos()).resolves.toEqual(alert);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/v1/alerts/active");
  });

  it("answers null when nothing is active", async () => {
    stubFetch(async () => Response.json({ alert: null }));

    await expect(getActiveSos()).resolves.toBeNull();
  });

  it("answers null rather than throwing when the user is signed out", async () => {
    stubFetch(async () =>
      Response.json({ error: { code: "UNAUTHORIZED", message: "no" } }, { status: 401 })
    );

    await expect(getActiveSos()).resolves.toBeNull();
  });

  it("answers null when the network is gone, so the tile still offers to send", async () => {
    stubFetch(async () => {
      throw new TypeError("Failed to fetch");
    });

    await expect(getActiveSos()).resolves.toBeNull();
  });
});

// Marking yourself safe: docs/specs/alerts/sos-resolve.md
describe("resolveSos", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("PUTs the alert's own resolve path", async () => {
    const fetchMock = stubFetch(async () => Response.json({ id: "alert_1", status: "RESOLVED" }));

    await expect(resolveSos("alert_1")).resolves.toEqual({ ok: true });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/alerts/alert_1/resolve");
    expect(init.method).toBe("PUT");
  });

  it("escapes the id rather than building the path by hand", async () => {
    const fetchMock = stubFetch(async () => Response.json({ id: "x" }));

    await resolveSos("a/../b");

    expect(fetchMock.mock.calls[0][0]).toBe("/api/v1/alerts/a%2F..%2Fb/resolve");
  });

  it("reports a 404 with the server's own message", async () => {
    stubFetch(async () =>
      Response.json({ error: { code: "NOT_FOUND", message: "SOS alert not found." } }, { status: 404 })
    );

    await expect(resolveSos("gone")).resolves.toEqual({
      ok: false,
      message: "SOS alert not found.",
    });
  });

  it("resolves instead of hanging when the request never answers", async () => {
    stubFetch(async () => {
      throw new DOMException("timed out", "TimeoutError");
    });

    const result = await resolveSos("alert_1", 5);

    expect(result).toEqual({ ok: false, message: "The server took too long to answer. Try again." });
  });
});
