import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { authMock } = vi.hoisted(() => ({ authMock: vi.fn() }));
vi.mock("../../packages/auth/src/auth", () => ({ auth: authMock }));

// createSelfReport indexes the new coordinates in Redis. Tests have no Redis,
// so the index is replaced; Postgres (PGlite) stays real.
const { indexIncident, getIncidentIdsInRadius } = vi.hoisted(() => ({
  indexIncident: vi.fn(),
  getIncidentIdsInRadius: vi.fn(),
}));
vi.mock("../../packages/redis/src/index", () => ({ indexIncident, getIncidentIdsInRadius }));

// The route pushes to users nearby with after(), once the response is sent.
// after() needs a real request scope, so it only collects the callback here:
// a test can check nothing ran before the response, then run it. The push
// itself is covered by report-push.test.ts.
const { notifyAboutReport, scheduled, push } = vi.hoisted(() => ({
  notifyAboutReport: vi.fn(),
  scheduled: [] as Array<() => Promise<unknown>>,
  push: { on: false },
}));
// `next` is installed for apps/web only, so the mock names the web app's copy:
// a bare "next/server" doesn't resolve from tests/ and would mock nothing.
vi.mock("../../apps/web/node_modules/next/server.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  after: (task: () => Promise<unknown>) => void scheduled.push(task),
}));
vi.mock("../../packages/nearby-push/src/index", () => ({ notifyAboutReport }));
vi.mock("../../packages/services/src/web-push", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  webPushEnabled: () => push.on,
}));

describe("POST /api/v1/incidents — a signed-in user reports an incident", () => {
  let prisma: any;
  let POST: any;

  const report = (body: unknown) =>
    POST(
      new Request("http://localhost/api/v1/incidents", {
        method: "POST",
        headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
    );

  // A valid report, so each case below states only the field it is about.
  const validReport = {
    title: "Downed power line across the sidewalk",
    category: "TRAFFIC_HAZARD",
    severity: "HIGH",
    description: "Sparking, nobody has taped it off",
    address: "120 Broadway",
    latitude: 40.7079,
    longitude: -74.0113,
  };

  beforeAll(async () => {
    // The PGlite door applies the real migrations when the client is created.
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;

    prisma = (await import("@project/db")).prisma;
    POST = (await import("../../apps/web/app/api/v1/incidents/route")).POST;
  });

  beforeEach(async () => {
    await prisma.incident.deleteMany();
    await prisma.user.deleteMany();
    await prisma.user.createMany({
      data: [
        {
          id: "reporter",
          email: "reporter@example.com",
          phoneNumber: "+15550000001",
          password: "hashed-password",
        },
        {
          id: "someone-else",
          email: "someone-else@example.com",
          phoneNumber: "+15550000002",
          password: "hashed-password",
        },
      ],
    });

    indexIncident.mockReset();
    indexIncident.mockResolvedValue(undefined);
    notifyAboutReport.mockReset();
    notifyAboutReport.mockResolvedValue({ matched: 0, sent: 0, failed: 0 });
    scheduled.length = 0;
    push.on = false;
    authMock.mockReset();
    authMock.mockResolvedValue({ user: { phoneNumber: "+15550000001", id: "reporter" } });
  });

  it("denies incomplete sessions before reading reports", async () => {
    authMock.mockResolvedValue({ user: { id: "reporter", phoneNumber: " " } });
    const { GET } = await import("../../apps/web/app/api/v1/incidents/route");
    expect((await GET()).status).toBe(401);
    expect((await report(validReport)).status).toBe(401);
    expect(await prisma.incident.count()).toBe(0);
  });

  it.each(["", "null", "https://localhost:3000", "http://other.localhost:3000"])(
    "denies untrusted origin %s before parsing", async (origin) => {
      const request = new Request("http://localhost/api/v1/incidents", {
        method: "POST", headers: origin ? { origin } : {}, body: JSON.stringify(validReport),
      });
      expect((await POST(request)).status).toBe(403);
      expect(request.bodyUsed).toBe(false);
      expect(await prisma.incident.count()).toBe(0);
    },
  );

  it("rejects malformed JSON before creating or scheduling", async () => {
    push.on = true;
    const res = await POST(new Request("http://localhost/", {
      method: "POST", headers: { origin: "http://localhost:3000" }, body: "{",
    }));
    expect(res.status).toBe(400);
    expect(await prisma.incident.count()).toBe(0);
    expect(scheduled).toHaveLength(0);
  });

  it("serializes concurrent admissions and keeps quotas account scoped", async () => {
    push.on = true;
    // Stub at the static seam for parallel calls: Vitest can bypass a
    // dynamic import mock while another resolution is in flight.
    const identity = vi.spyOn(await import("../../packages/auth/src/current-user"), "currentUserId").mockResolvedValue("reporter");
    const responses = await Promise.all(Array.from({ length: 6 }, (_, i) =>
      report({ ...validReport, title: "Report " + i }))).finally(() => identity.mockRestore());
    expect(responses.filter(r => r.status === 201)).toHaveLength(5);
    expect(responses.find(r => r.status === 429)?.headers.get("Retry-After")).toBe("60");
    expect(await prisma.incident.count()).toBe(5);
    expect(scheduled).toHaveLength(5);
    expect(indexIncident).toHaveBeenCalledTimes(5);
    authMock.mockResolvedValue({ user: { id: "someone-else", phoneNumber: "+15550000002" } });
    expect((await report(validReport)).status).toBe(201);
  });

  it("writes the report, attributes it to the session user, and leaves it unverified", async () => {
    const response = await report(validReport);

    expect(response.status).toBe(201);
    const payload = await response.json();
    expect(payload.title).toBe(validReport.title);
    expect(payload.severity).toBe("HIGH");

    const saved = await prisma.incident.findUniqueOrThrow({ where: { id: payload.id } });
    expect(saved.reporterId).toBe("reporter");
    expect(saved.source).toBe("USER_REPORT");
    expect(saved.status).toBe("ACTIVE");
    // Null is what makes this a community report rather than a confirmed one;
    // externalId is the public feeds' dedupe key and must stay free.
    expect(saved.verifiedAt).toBeNull();
    expect(saved.externalId).toBeNull();
    // Expires two hours after filing unless someone confirms it
    // (docs/specs/incidents/still-there.md).
    expect(saved.ttlExpiresAt.getTime() - saved.createdAt.getTime()).toBe(2 * 60 * 60 * 1000);

    expect(indexIncident).toHaveBeenCalledWith(payload.id, 40.7079, -74.0113);
  });

  it("does not return the reporter id to the client", async () => {
    const payload = await (await report(validReport)).json();

    expect(payload).not.toHaveProperty("reporterId");
    expect(payload).not.toHaveProperty("reporter");
  });

  it("ignores a userId in the body rather than rejecting it", async () => {
    const response = await report({ ...validReport, userId: "someone-else", reporterId: "someone-else" });

    expect(response.status).toBe(201);
    const saved = await prisma.incident.findUniqueOrThrow({
      where: { id: (await response.json()).id },
    });
    expect(saved.reporterId).toBe("reporter");
  });

  // Each case is the only invalid field in an otherwise valid report, so a
  // 400 can only come from the rule named.
  const rejected: { why: string; patch: Record<string, unknown> }[] = [
    { why: "latitude above the pole", patch: { latitude: 91 } },
    { why: "longitude past the date line", patch: { longitude: -181 } },
    { why: "an empty title", patch: { title: "" } },
    { why: "a title of only whitespace", patch: { title: "   " } },
    { why: "a title over 100 characters", patch: { title: "x".repeat(101) } },
    { why: "a category outside the enum", patch: { category: "ALIEN_INVASION" } },
    // CRITICAL belongs to verified agency feeds: one unverified report must not
    // outrank a confirmed structural fire.
    { why: "severity CRITICAL", patch: { severity: "CRITICAL" } },
    { why: "a missing category", patch: { category: undefined } },
    { why: "missing coordinates", patch: { latitude: undefined, longitude: undefined } },
  ];

  it.each(rejected)("400 VALIDATION_ERROR and no row written: $why", async ({ patch }) => {
    const response = await report({ ...validReport, ...patch });

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.message).toEqual(expect.any(String));

    expect(await prisma.incident.count()).toBe(0);
    expect(indexIncident).not.toHaveBeenCalled();
  });

  it("refuses a signed-out caller, writes nothing, and reads no body", async () => {
    authMock.mockResolvedValue(null);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const body = new Request("http://localhost/api/v1/incidents", {
        method: "POST",
        headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
        body: JSON.stringify(validReport),
      });
      const response = await POST(body);

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({
        error: { code: "UNAUTHORIZED", message: "Authentication is required." },
      });
      // Identity is settled before the body is touched.
      expect(body.bodyUsed).toBe(false);
      expect(await prisma.incident.count()).toBe(0);
      expect(indexIncident).not.toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });

  it("still succeeds when the coordinate index is unreachable", async () => {
    indexIncident.mockRejectedValue(new Error("redis unreachable"));

    const response = await report(validReport);

    // Postgres is the source of truth and the feed reads it directly, so a
    // failed index degrades radius search, not the request.
    expect(response.status).toBe(201);
    expect(await prisma.incident.count()).toBe(1);
  });

  describe("the nearby push (docs/specs/alerts/nearby-incident-push.md)", () => {
    it("pushes the new report exactly once, and only after the response", async () => {
      push.on = true;

      const response = await report(validReport);

      expect(response.status).toBe(201);
      const { id } = await response.json();
      expect(scheduled).toHaveLength(1);
      expect(notifyAboutReport).not.toHaveBeenCalled();

      await scheduled[0]();
      expect(notifyAboutReport).toHaveBeenCalledTimes(1);
      expect(notifyAboutReport).toHaveBeenCalledWith(id);
    });

    it("logs a push that throws, and the reporter still has their 201 and report", async () => {
      push.on = true;
      notifyAboutReport.mockRejectedValue(new Error("push service unreachable"));
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});

      try {
        const response = await report(validReport);
        expect(response.status).toBe(201);

        await expect(scheduled[0]()).resolves.toBeUndefined();
        // The cause rides along; without it the log says only that something failed.
        expect(logged).toHaveBeenCalledWith("incident-report-push-error", {
          incidentId: expect.any(String),
          error: "Error: push service unreachable",
        });
        expect(await prisma.incident.count()).toBe(1);
      } finally {
        logged.mockRestore();
      }
    });

    it("schedules nothing when push isn't configured", async () => {
      const response = await report(validReport);

      expect(response.status).toBe(201);
      expect(scheduled).toHaveLength(0);
    });

    it("schedules nothing for a report that fails validation", async () => {
      push.on = true;

      const response = await report({ ...validReport, title: "" });

      expect(response.status).toBe(400);
      expect(scheduled).toHaveLength(0);
    });
  });

  it("returns the standard error shape without leaking a database failure", async () => {
    const broken = vi
      .spyOn(prisma, "$transaction")
      .mockRejectedValue(new Error("connect ECONNREFUSED 127.0.0.1:5432"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const response = await report(validReport);

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({
        error: { code: "INTERNAL_ERROR", message: "Something went wrong." },
      });
      // Kept for us, never for the caller: the log is the only trace.
      expect(logged).toHaveBeenCalledWith("incident-self-report-error", expect.any(Error));
    } finally {
      broken.mockRestore();
      logged.mockRestore();
    }
  });
});

// Verification for the self-report flow:
// pnpm vitest run tests/integration/self-report.test.ts
