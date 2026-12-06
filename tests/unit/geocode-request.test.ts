import { afterEach, describe, expect, it, vi } from "vitest";
import { findAddress } from "../../apps/web/app/_components/geocode-request";

const MATCH = {
  source: "nominatim",
  label: "Empire State Building, 350, 5th Avenue, Manhattan, New York, 10118, United States",
  latitude: 40.7484284,
  longitude: -73.9856546,
};

function stubFetch(impl: (url: string, init: RequestInit) => Promise<Response>) {
  const fetchMock = vi.fn(impl);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("findAddress", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns the match and sends the address as an encoded query", async () => {
    const fetchMock = stubFetch(async () => Response.json(MATCH));

    await expect(findAddress("350 5th Ave, New York & Co")).resolves.toEqual({ ok: true, match: MATCH });
    const url = new URL(fetchMock.mock.calls[0]![0], "http://localhost");
    expect(url.pathname).toBe("/api/v1/geocode");
    expect(url.searchParams.get("q")).toBe("350 5th Ave, New York & Co");
  });

  it("turns a lookup that never answers into an error instead of waiting forever", async () => {
    stubFetch(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        })
    );

    await expect(findAddress("350 5th Ave", 20)).resolves.toEqual({
      ok: false,
      message: "Address lookup took too long. Try again, or tap the map instead.",
    });
  });

  it("shows the server's not-found message", async () => {
    stubFetch(async () =>
      Response.json(
        { error: { code: "NOT_FOUND", message: "No match for that address." } },
        { status: 404 }
      )
    );

    await expect(findAddress("zzzz nowhere")).resolves.toEqual({
      ok: false,
      message: "No match for that address.",
    });
  });

  it("reports a network failure as unreachable", async () => {
    stubFetch(async () => {
      throw new TypeError("fetch failed");
    });

    await expect(findAddress("350 5th Ave")).resolves.toEqual({
      ok: false,
      message: "Couldn't reach the server. Check your connection and try again.",
    });
  });

  it("falls back to a generic message when the error body isn't JSON", async () => {
    stubFetch(async () => new Response("<html>502 Bad Gateway</html>", { status: 502 }));

    await expect(findAddress("350 5th Ave")).resolves.toEqual({
      ok: false,
      message: "Address lookup failed. Try again, or tap the map instead.",
    });
  });

  it("rejects a 200 whose body isn't a match", async () => {
    stubFetch(async () => Response.json({ latitude: "40.7", longitude: -74 }));

    await expect(findAddress("350 5th Ave")).resolves.toEqual({
      ok: false,
      message: "Address lookup failed. Try again, or tap the map instead.",
    });
  });
});
