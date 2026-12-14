import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Still there / Not there: docs/specs/incidents/still-there.md
const { authMock } = vi.hoisted(() => ({ authMock: vi.fn() }));
vi.mock("../../packages/auth/src/auth", () => ({ auth: authMock }));

// A degree of latitude is ~69.05 mi, so a due-north offset is a known distance.
const MILES_PER_DEGREE_LAT = 69.05;
const SPOT = { latitude: 40.758, longitude: -73.9855 };
const northBy = (miles: number) => ({
  latitude: SPOT.latitude + miles / MILES_PER_DEGREE_LAT,
  longitude: SPOT.longitude,
});

const NEAR = northBy(0.2);
const UNKNOWN_ID = "cjld2cjxh0000qzrmn831i7rn";
const USERS = ["reporter", "u1", "u2", "u3", "u4", "u5", "u6"];

describe("PUT/DELETE /api/v1/incidents/[id]/mark", () => {
  let prisma: any;
  let PUT: any;
  let DELETE: any;

  const as = (userId: string | null) =>
    authMock.mockResolvedValue(userId ? { user: { phoneNumber: "+15550000001", id: userId } } : null);

  const put = (id: string, body: unknown) =>
    PUT(
      new Request(`http://localhost/api/v1/incidents/${id}/mark`, {
        method: "PUT",
        headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id }) },
    );

  const del = (id: string) =>
    DELETE(new Request(`http://localhost/api/v1/incidents/${id}/mark`, { headers: { Origin: "http://localhost:3000" }, method: "DELETE" }), {
      params: Promise.resolve({ id }),
    });

  const answerAs = async (userId: string, id: string, answer: string, position: object | null = NEAR) => {
    as(userId);
    return put(id, position ? { answer, ...position } : { answer });
  };

  const residentReport = (data: Record<string, unknown> = {}) =>
    prisma.incident.create({
      data: {
        title: "Downed tree across the path",
        severity: "MEDIUM",
        source: "USER_REPORT",
        reporterId: "reporter",
        ttlExpiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
        ...SPOT,
        ...data,
      },
    });

  const reload = (id: string) => prisma.incident.findUniqueOrThrow({ where: { id } });
  const updatesOf = (id: string) => prisma.incidentUpdate.findMany({ where: { incidentId: id } });
  const marksOf = (id: string) => prisma.incidentMark.findMany({ where: { incidentId: id } });

  beforeAll(async () => {
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;

    prisma = (await import("@project/db")).prisma;
    ({ PUT, DELETE } = await import("../../apps/web/app/api/v1/incidents/[id]/mark/route"));
  });

  beforeEach(async () => {
    await prisma.incident.deleteMany();
    await prisma.user.deleteMany();
    await prisma.user.createMany({
      data: USERS.map((id, i) => ({ id, email: `${id}@example.com`, phoneNumber: `+1555000000${i}` })),
    });
    authMock.mockReset();
  });

  it("confirms a report: saves the mark, sets lastConfirmedAt, pushes expiry two hours out", async () => {
    const incident = await residentReport();
    const before = Date.now();

    const response = await answerAs("u1", incident.id, "STILL_THERE");

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ status: "ACTIVE", stillThere: 1, notThere: 0, yourAnswer: "STILL_THERE" });

    const row = await reload(incident.id);
    expect(row.lastConfirmedAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(row.ttlExpiresAt.getTime() - row.lastConfirmedAt.getTime()).toBe(2 * 60 * 60 * 1000);
  });

  it("does not allow nearby marks on a report without coordinates", async () => {
    const incident = await residentReport({ latitude: null, longitude: null });

    const response = await answerAs("u1", incident.id, "STILL_THERE");

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("NOT_MARKABLE");
    expect(await marksOf(incident.id)).toHaveLength(0);
  });

  it("stores no coordinates on the mark", async () => {
    const incident = await residentReport();
    await answerAs("u1", incident.id, "STILL_THERE");

    const [mark] = await marksOf(incident.id);
    expect(Object.keys(mark).sort()).toEqual(["answer", "answeredAt", "id", "incidentId", "userId"]);
  });

  it("resolves a report on the third Not there, with one timeline entry", async () => {
    const incident = await residentReport();
    await answerAs("u1", incident.id, "NOT_THERE");
    await answerAs("u2", incident.id, "NOT_THERE");
    expect((await reload(incident.id)).status).toBe("ACTIVE");

    const response = await answerAs("u3", incident.id, "NOT_THERE", northBy(0.3));

    expect(response.status).toBe(200);
    expect((await response.json()).status).toBe("RESOLVED");
    const row = await reload(incident.id);
    expect(row.status).toBe("RESOLVED");
    expect(row.resolvedAt).toBeInstanceOf(Date);
    const updates = await updatesOf(incident.id);
    expect(updates.map((u: any) => u.message)).toEqual(["Closed: 3 people nearby said it's no longer there."]);
  });

  it("counts a repeated answer from the same user once", async () => {
    const incident = await residentReport();
    await answerAs("u1", incident.id, "NOT_THERE");
    await answerAs("u1", incident.id, "NOT_THERE");
    const third = await answerAs("u1", incident.id, "NOT_THERE");

    expect(third.status).toBe(200);
    expect((await third.json()).notThere).toBe(1);
    expect(await marksOf(incident.id)).toHaveLength(1);
    expect((await reload(incident.id)).status).toBe("ACTIVE");
  });

  it("resets the Not there count on a Still there", async () => {
    const incident = await residentReport();
    await answerAs("u1", incident.id, "NOT_THERE");
    await answerAs("u2", incident.id, "NOT_THERE");
    await answerAs("u3", incident.id, "STILL_THERE");
    await answerAs("u4", incident.id, "NOT_THERE");
    const fifth = await answerAs("u5", incident.id, "NOT_THERE");

    // Four Not there marks exist, but only the two after the Still there count.
    expect((await fifth.json()).notThere).toBe(2);
    expect((await reload(incident.id)).status).toBe("ACTIVE");

    await answerAs("u6", incident.id, "NOT_THERE");
    expect((await reload(incident.id)).status).toBe("RESOLVED");
  });

  it("switching Not there to Still there removes the Not there and confirms", async () => {
    const incident = await residentReport();
    await answerAs("u1", incident.id, "NOT_THERE");

    const response = await answerAs("u1", incident.id, "STILL_THERE");

    expect(await response.json()).toMatchObject({ stillThere: 1, notThere: 0, yourAnswer: "STILL_THERE" });
    const marks = await marksOf(incident.id);
    expect(marks.map((m: any) => m.answer)).toEqual(["STILL_THERE"]);
    expect((await reload(incident.id)).lastConfirmedAt).toBeInstanceOf(Date);
  });

  it("lets the reporter close their own report from 4 mi away with no position", async () => {
    const incident = await residentReport();

    const response = await answerAs("reporter", incident.id, "NOT_THERE", null);

    expect(response.status).toBe(200);
    expect((await reload(incident.id)).status).toBe("RESOLVED");
    const updates = await updatesOf(incident.id);
    expect(updates.map((u: any) => u.message)).toEqual(["Closed by the person who reported it."]);
  });

  it("holds the reporter's Still there to the radius", async () => {
    const incident = await residentReport();

    const response = await answerAs("reporter", incident.id, "STILL_THERE", northBy(4));

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("TOO_FAR");
    expect(await marksOf(incident.id)).toHaveLength(0);
    expect((await reload(incident.id)).lastConfirmedAt).toBeNull();
  });

  it("accepts an answer just inside half a mile and refuses one just outside", async () => {
    const incident = await residentReport();

    expect((await answerAs("u1", incident.id, "STILL_THERE", northBy(0.49))).status).toBe(200);

    const outside = await answerAs("u2", incident.id, "NOT_THERE", northBy(0.6));
    expect(outside.status).toBe(403);
    expect(await outside.json()).toEqual({
      error: { code: "TOO_FAR", message: "You need to be within 0.5 mi of this report to answer." },
    });
    expect(await marksOf(incident.id)).toHaveLength(1);
  });

  it("refuses an answer on an official incident", async () => {
    const incident = await residentReport({ source: "NWS", reporterId: null, ttlExpiresAt: null });

    const response = await answerAs("u1", incident.id, "NOT_THERE");

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("NOT_MARKABLE");
    expect(await marksOf(incident.id)).toHaveLength(0);
  });

  it("refuses an answer on a report that is already closed", async () => {
    const incident = await residentReport({ status: "RESOLVED" });

    const response = await answerAs("u1", incident.id, "STILL_THERE");

    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("CONFLICT");
    expect(await marksOf(incident.id)).toHaveLength(0);
  });

  it("closes once when two third answers arrive together", async () => {
    const incident = await residentReport();
    await answerAs("u1", incident.id, "NOT_THERE");
    await answerAs("u2", incident.id, "NOT_THERE");

    authMock.mockReset();
    authMock.mockResolvedValueOnce({ user: { phoneNumber: "+15550000001", id: "u3" } }).mockResolvedValueOnce({ user: { phoneNumber: "+15550000001", id: "u4" } });
    await Promise.all([
      put(incident.id, { answer: "NOT_THERE", ...NEAR }),
      put(incident.id, { answer: "NOT_THERE", ...NEAR }),
    ]);

    expect((await reload(incident.id)).status).toBe("RESOLVED");
    expect(await updatesOf(incident.id)).toHaveLength(1);
  });

  describe("answer order (markIncident with a fixed clock)", () => {
    let markIncident: any;
    const T = new Date("2026-12-09T18:00:00.000Z");
    const at = (d: Date) => () => d;
    const notThere = { answer: "NOT_THERE", ...NEAR };
    const stillThere = { answer: "STILL_THERE", ...NEAR };

    beforeAll(async () => {
      ({ markIncident } = await import("@project/domain"));
    });

    it("counts Not there answers stamped in the same millisecond as the confirmation", async () => {
      const incident = await residentReport();
      await markIncident("u1", incident.id, stillThere, at(T));
      await markIncident("u2", incident.id, notThere, at(T));
      await markIncident("u3", incident.id, notThere, at(T));
      const third = await markIncident("u4", incident.id, notThere, at(T));

      expect(third.summary.status).toBe("RESOLVED");
    });

    it("never moves lastConfirmedAt backward for an answer stamped before it", async () => {
      const incident = await residentReport();
      await markIncident("u1", incident.id, stillThere, at(T));
      await markIncident("u2", incident.id, notThere, at(new Date(T.getTime() + 5)));
      await markIncident("u3", incident.id, notThere, at(new Date(T.getTime() + 6)));

      // A confirmation whose clock reads earlier than the last one still lands after it,
      // so the two Not there answers it follows stop counting.
      const late = await markIncident("u4", incident.id, stillThere, at(new Date(T.getTime() - 10)));

      expect(late.summary.notThere).toBe(0);
      const row = await reload(incident.id);
      expect(row.lastConfirmedAt.getTime()).toBeGreaterThan(T.getTime());
      await markIncident("u5", incident.id, notThere, at(new Date(T.getTime() + 7)));
      expect((await reload(incident.id)).status).toBe("ACTIVE");
    });
  });

  it("takes an answer back without undoing the confirmation", async () => {
    const incident = await residentReport();
    await answerAs("u1", incident.id, "STILL_THERE");
    const confirmed = await reload(incident.id);

    as("u1");
    const response = await del(incident.id);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ stillThere: 0, yourAnswer: null });
    expect(await marksOf(incident.id)).toHaveLength(0);
    const row = await reload(incident.id);
    expect(row.lastConfirmedAt).toEqual(confirmed.lastConfirmedAt);
    expect(row.ttlExpiresAt).toEqual(confirmed.ttlExpiresAt);
  });

  it("requires a position from anyone but the closing reporter", async () => {
    const incident = await residentReport();

    const response = await answerAs("u1", incident.id, "NOT_THERE", null);

    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("VALIDATION_ERROR");
    expect(await marksOf(incident.id)).toHaveLength(0);
  });

  const malformed: { why: string; body: unknown }[] = [
    { why: "an answer outside the enum", body: { answer: "MAYBE", ...NEAR } },
    { why: "a latitude past the pole", body: { answer: "STILL_THERE", latitude: 91, longitude: -74 } },
    { why: "half a position", body: { answer: "STILL_THERE", latitude: 40.7 } },
  ];
  for (const { why, body } of malformed) {
    it(`rejects ${why} with 400 and writes nothing`, async () => {
      const incident = await residentReport();
      as("u1");

      const response = await put(incident.id, body);

      expect(response.status).toBe(400);
      expect((await response.json()).error.code).toBe("VALIDATION_ERROR");
      expect(await marksOf(incident.id)).toHaveLength(0);
    });
  }

  it("returns 401 with no session, and writes nothing", async () => {
    const incident = await residentReport();
    as(null);

    const response = await put(incident.id, { answer: "NOT_THERE", ...NEAR });

    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe("UNAUTHORIZED");
    expect(await marksOf(incident.id)).toHaveLength(0);
  });

  it("returns 404 for an unknown incident, on both methods", async () => {
    as("u1");
    expect((await put(UNKNOWN_ID, { answer: "STILL_THERE", ...NEAR })).status).toBe(404);
    expect((await del(UNKNOWN_ID)).status).toBe(404);
  });

  it("returns 400 for a malformed id", async () => {
    as("u1");
    expect((await put("not-a-cuid", { answer: "STILL_THERE", ...NEAR })).status).toBe(400);
  });
});
