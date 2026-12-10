import { afterEach, describe, expect, it, vi } from "vitest";
import {
  countPhrases,
  deleteMark,
  optimisticSummary,
  putMark,
  resultMessage,
  type MarkSummaryJson,
} from "../../apps/web/app/incident_feed/mark-request";

// The browser side of docs/specs/incidents/still-there.md
const SUMMARY: MarkSummaryJson = {
  status: "ACTIVE",
  stillThere: 0,
  notThere: 0,
  lastConfirmedAt: null,
  yourAnswer: null,
};

function stubFetch(impl: (url: string, init: RequestInit) => Promise<Response>) {
  const fetchMock = vi.fn(impl);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("putMark / deleteMark", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends the answer with the position as JSON", async () => {
    const fetchMock = stubFetch(async () => Response.json({ ...SUMMARY, stillThere: 1 }));

    const result = await putMark("inc_1", "STILL_THERE", { latitude: 40.7, longitude: -74 });

    expect(result).toEqual({ ok: true, summary: { ...SUMMARY, stillThere: 1 } });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/incidents/inc_1/mark");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body as string)).toEqual({ answer: "STILL_THERE", latitude: 40.7, longitude: -74 });
  });

  it("sends no position for the reporter's own Not there", async () => {
    const fetchMock = stubFetch(async () => Response.json({ ...SUMMARY, status: "RESOLVED" }));

    await putMark("inc_1", "NOT_THERE", null);

    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toEqual({ answer: "NOT_THERE" });
  });

  it("takes an answer back with DELETE and no body", async () => {
    const fetchMock = stubFetch(async () => Response.json(SUMMARY));

    await deleteMark("inc_1");

    const [, init] = fetchMock.mock.calls[0];
    expect(init.method).toBe("DELETE");
    expect(init.body).toBeUndefined();
  });

  it("shows the route's own message for a refusal", async () => {
    stubFetch(async () =>
      Response.json(
        { error: { code: "TOO_FAR", message: "You need to be within 0.5 mi of this report to answer." } },
        { status: 403 },
      ),
    );

    await expect(putMark("inc_1", "NOT_THERE", { latitude: 41, longitude: -74 })).resolves.toEqual({
      ok: false,
      message: "You need to be within 0.5 mi of this report to answer.",
    });
  });

  it("says the server couldn't be reached when fetch throws", async () => {
    stubFetch(async () => {
      throw new TypeError("Failed to fetch");
    });

    const result = await putMark("inc_1", "STILL_THERE", { latitude: 40.7, longitude: -74 });
    expect(result).toEqual({ ok: false, message: expect.stringMatching(/Couldn't reach the server/) });
  });
});

describe("countPhrases", () => {
  it("is empty when nobody has answered", () => {
    expect(countPhrases(SUMMARY)).toEqual([]);
  });

  it("uses the singular for one", () => {
    expect(countPhrases({ stillThere: 1, notThere: 1 })).toEqual(["Confirmed by 1 person", "1 says it's gone"]);
  });

  it("uses the plural above one and leaves zero out", () => {
    expect(countPhrases({ stillThere: 4, notThere: 0 })).toEqual(["Confirmed by 4 people"]);
    expect(countPhrases({ stillThere: 0, notThere: 2 })).toEqual(["2 say it's gone"]);
  });
});

describe("optimisticSummary", () => {
  const NOW = "2026-12-09T18:00:00.000Z";

  it("presses Still there, counts it, and resets the Not there count", () => {
    expect(optimisticSummary({ ...SUMMARY, notThere: 2 }, "STILL_THERE", NOW)).toEqual({
      ...SUMMARY,
      stillThere: 1,
      notThere: 0,
      lastConfirmedAt: NOW,
      yourAnswer: "STILL_THERE",
    });
  });

  it("moves the viewer's count when they switch answers", () => {
    expect(
      optimisticSummary({ ...SUMMARY, stillThere: 2, yourAnswer: "STILL_THERE" }, "NOT_THERE", NOW),
    ).toMatchObject({ stillThere: 1, notThere: 1, yourAnswer: "NOT_THERE" });
  });

  it("takes the answer back when the pressed button is tapped", () => {
    expect(optimisticSummary({ ...SUMMARY, notThere: 2, yourAnswer: "NOT_THERE" }, "NOT_THERE", NOW)).toMatchObject({
      notThere: 1,
      yourAnswer: null,
    });
  });

  it("never predicts the report closing", () => {
    expect(optimisticSummary({ ...SUMMARY, notThere: 2 }, "NOT_THERE", NOW).status).toBe("ACTIVE");
  });
});

describe("resultMessage", () => {
  it("says the report closed when the answer closed it", () => {
    expect(resultMessage(SUMMARY, { ...SUMMARY, status: "RESOLVED", yourAnswer: "NOT_THERE" })).toMatch(
      /^Report closed/,
    );
  });

  it("names the answer that was saved", () => {
    expect(resultMessage(SUMMARY, { ...SUMMARY, yourAnswer: "STILL_THERE" })).toBe(
      "Thanks. You said it's still there.",
    );
    expect(resultMessage(SUMMARY, { ...SUMMARY, yourAnswer: "NOT_THERE" })).toBe("Thanks. You said it's not there.");
  });

  it("says when an answer was taken back", () => {
    expect(resultMessage({ ...SUMMARY, yourAnswer: "STILL_THERE" }, SUMMARY)).toBe("Your answer was taken back.");
  });
});
