import { afterEach, describe, expect, it, vi } from "vitest";
import { postSosAlert } from "../../apps/web/app/_components/sos-request";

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

    await expect(postSosAlert(COORDS)).resolves.toEqual({ ok: true, contactCount: 2 });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/alerts");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual(COORDS);
  });

  it("reads the cooldown as already sent rather than as a failure to retry", async () => {
    stubFetch(async () =>
      Response.json(
        { error: { code: "SOS_RECENTLY_TRIGGERED", message: "server copy" } },
        { status: 409 }
      )
    );

    const result = await postSosAlert(COORDS);

    expect(result).toEqual({
      ok: false,
      alreadySent: true,
      message: "Your contacts were just alerted.",
    });
  });

  it("tells a user with no contacts to add one", async () => {
    stubFetch(async () =>
      Response.json({ error: { code: "NO_EMERGENCY_CONTACTS", message: "server copy" } }, { status: 409 })
    );

    const result = await postSosAlert(COORDS);

    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ alreadySent: false });
    expect("message" in result && result.message).toContain("Add an emergency contact");
  });

  it("passes any other error's message through, since the route never leaks a raw one", async () => {
    stubFetch(async () =>
      Response.json({ error: { code: "UNAUTHORIZED", message: "Authentication is required." } }, { status: 401 })
    );

    await expect(postSosAlert(COORDS)).resolves.toEqual({
      ok: false,
      alreadySent: false,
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

    await expect(postSosAlert(COORDS)).resolves.toEqual({ ok: true, contactCount: 0 });
  });
});
