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

  it("ignores unverified proximity and preserves status, confirmation and expiry", async () => {
    const incident = await residentReport();
    for (const id of ["u1", "u2", "u3", "reporter"]) {
      expect((await answerAs(id, incident.id, "STILL_THERE", SPOT)).status).toBe(403);
      if (id !== "reporter") {
        expect((await answerAs(id, incident.id, "NOT_THERE", SPOT)).status).toBe(403);
      }
    }
    expect(await reload(incident.id)).toEqual(incident);
    expect(await marksOf(incident.id)).toHaveLength(0);
    expect(await updatesOf(incident.id)).toHaveLength(0);
  });

  it("serializes simultaneous owner closures", async () => {
    const incident = await residentReport();
    as("reporter");
    // Stub at the static seam for parallel calls: Vitest can bypass a
    // dynamic import mock while another resolution is in flight.
    const identity = vi.spyOn(await import("../../packages/auth/src/current-user"), "currentUserId").mockResolvedValue("reporter");
    const responses = await Promise.all([1, 2].map(() => put(incident.id, { answer: "NOT_THERE" }))).finally(() => identity.mockRestore());
    expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
    expect(await updatesOf(incident.id)).toHaveLength(1);
  });

  it("does not allow nearby marks on a report without coordinates", async () => {
    const incident = await residentReport({ latitude: null, longitude: null });

    const response = await answerAs("u1", incident.id, "STILL_THERE");

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("NOT_MARKABLE");
    expect(await marksOf(incident.id)).toHaveLength(0);
  });

  it("lets the reporter close their own report from 4 mi away with no position", async () => {
    const incident = await residentReport();

    const response = await answerAs("reporter", incident.id, "NOT_THERE", null);

    expect(response.status).toBe(200);
    expect((await reload(incident.id)).status).toBe("RESOLVED");
    const updates = await updatesOf(incident.id);
    expect(updates.map((u: any) => u.message)).toEqual(["Closed by the person who reported it."]);
  });

  it("counts the closing answer after a confirmation stamped by a clock running ahead", async () => {
    // A Still there kept from before the pause, stamped a minute in the future.
    const confirmed = new Date(Date.now() + 60_000);
    const incident = await residentReport({ lastConfirmedAt: confirmed });

    const response = await answerAs("reporter", incident.id, "NOT_THERE", null);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "RESOLVED", notThere: 1, yourAnswer: "NOT_THERE" });
    const [mark] = await marksOf(incident.id);
    expect(mark.answeredAt.getTime()).toBeGreaterThan(confirmed.getTime());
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


  it("rejects an answer outside the enum with 400 and writes nothing", async () => {
    const incident = await residentReport();
    as("u1");

    const response = await put(incident.id, { answer: "MAYBE" });

    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("VALIDATION_ERROR");
    expect(await marksOf(incident.id)).toHaveLength(0);
  });

  it("ignores a position in the body", async () => {
    // Proximity voting is paused (ADR-0026): the body carries the answer and
    // nothing else. A client that still sends a position is answered the same
    // way, and the position reaches neither the row nor the mark.
    const incident = await residentReport();
    as("reporter");

    const response = await put(incident.id, {
      answer: "NOT_THERE",
      latitude: 41.5,
      longitude: -74.5,
    });

    expect(response.status).toBe(200);
    expect(await reload(incident.id)).toMatchObject(SPOT);
  });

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
