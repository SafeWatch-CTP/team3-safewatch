import { afterEach, describe, expect, it, vi } from "vitest";
import { postSelfReport } from "../../apps/web/app/_components/report-request";

const REPORT = {
  title: "Downed power line",
  category: "TRAFFIC_HAZARD",
  severity: "HIGH",
  latitude: 40.7079,
  longitude: -74.0113,
} as const;

function stubFetch(impl: (url: string, init: RequestInit) => Promise<Response>) {
  const fetchMock = vi.fn(impl);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("postSelfReport", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts the report as JSON and returns the new id", async () => {
    const fetchMock = stubFetch(async () => Response.json({ id: "inc_1" }, { status: 201 }));

    await expect(postSelfReport(REPORT)).resolves.toEqual({ ok: true, incidentId: "inc_1" });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/incidents");
    expect(init.method).toBe("POST");
    // No reporter id: the route takes the user from the session.
    expect(JSON.parse(init.body as string)).toEqual(REPORT);
  });

  it("surfaces the validation message the route sends", async () => {
    stubFetch(async () =>
      Response.json({ error: { code: "VALIDATION_ERROR", message: "Too long" } }, { status: 400 })
    );

    await expect(postSelfReport(REPORT)).resolves.toEqual({ ok: false, message: "Too long" });
  });

  it("surfaces the generic message on a 500 and never a raw error", async () => {
    stubFetch(async () =>
      Response.json(
        { error: { code: "INTERNAL_ERROR", message: "Something went wrong." } },
        { status: 500 }
      )
    );

    await expect(postSelfReport(REPORT)).resolves.toEqual({
      ok: false,
      message: "Something went wrong.",
    });
  });

  it("reports a timeout rather than hanging", async () => {
    stubFetch(async () => {
      throw new DOMException("timed out", "TimeoutError");
    });

    await expect(postSelfReport(REPORT, 1)).resolves.toEqual({
      ok: false,
      message: "The server took too long to answer. Try again.",
    });
  });

  it("reports an unreachable server", async () => {
    stubFetch(async () => {
      throw new TypeError("Failed to fetch");
    });

    await expect(postSelfReport(REPORT)).resolves.toEqual({
      ok: false,
      message: "Couldn't reach the server. Check your connection and try again.",
    });
  });
});
