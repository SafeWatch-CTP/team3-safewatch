import { afterEach, describe, expect, it, vi } from "vitest";
import { findAddresses } from "../../apps/web/app/_components/geocode-request";

const NYC = { latitude: 40.7128, longitude: -74.006 };
const RESULT = {
  label: "Empire State Building, 350 5th Avenue, New York, New York 10118",
  latitude: 40.7484284,
  longitude: -73.9856546,
};

function stubFetch(impl: (url: string, init: RequestInit) => Promise<Response>) {
  const fetchMock = vi.fn(impl);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

// Never settles on its own; only an abort signal can end it.
function hangUntilAborted(_url: string, init: RequestInit) {
  return new Promise<Response>((_resolve, reject) => {
    init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
  });
}

describe("findAddresses", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns the results and sends the text and bias as an encoded query", async () => {
    const fetchMock = stubFetch(async () => Response.json({ source: "photon", results: [RESULT] }));

    await expect(findAddresses("350 5th Ave & Co", NYC)).resolves.toEqual({
      ok: true,
      source: "photon",
      results: [RESULT],
    });
    const url = new URL(fetchMock.mock.calls[0]![0], "http://localhost");
    expect(url.pathname).toBe("/api/v1/geocode");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: "350 5th Ave & Co",
      lat: "40.7128",
      lon: "-74.006",
    });
  });

  it("turns a lookup that never answers into an error instead of waiting forever", async () => {
    stubFetch(hangUntilAborted);

    await expect(findAddresses("350 5th Ave", NYC, undefined, 20)).resolves.toEqual({
      ok: false,
      cancelled: false,
      message: "Address lookup took too long. Try again, or tap the map instead.",
    });
  });

  it("reports a cancelled lookup as cancelled, with no message to show", async () => {
    stubFetch(hangUntilAborted);
    const controller = new AbortController();

    const pending = findAddresses("350 5th Ave", NYC, controller.signal);
    controller.abort();

    await expect(pending).resolves.toEqual({ ok: false, cancelled: true });
  });

  it("shows the server's error message", async () => {
    stubFetch(async () =>
      Response.json(
        { error: { code: "VALIDATION_ERROR", message: "Enter at least 3 characters of the address." } },
        { status: 400 }
      )
    );

    await expect(findAddresses("ab", NYC)).resolves.toEqual({
      ok: false,
      cancelled: false,
      message: "Enter at least 3 characters of the address.",
    });
  });

  it("reports a network failure as unreachable", async () => {
    stubFetch(async () => {
      throw new TypeError("fetch failed");
    });

    await expect(findAddresses("350 5th Ave", NYC)).resolves.toEqual({
      ok: false,
      cancelled: false,
      message: "Couldn't reach the server. Check your connection and try again.",
    });
  });

  it("falls back to a generic message when the error body isn't JSON", async () => {
    stubFetch(async () => new Response("<html>502 Bad Gateway</html>", { status: 502 }));

    await expect(findAddresses("350 5th Ave", NYC)).resolves.toEqual({
      ok: false,
      cancelled: false,
      message: "Address lookup failed. Try again, or tap the map instead.",
    });
  });

  it("rejects a 200 whose body isn't a result list", async () => {
    stubFetch(async () => Response.json({ source: "photon", results: [{ label: "x", latitude: "40" }] }));

    await expect(findAddresses("350 5th Ave", NYC)).resolves.toMatchObject({ ok: false, cancelled: false });
  });
});
