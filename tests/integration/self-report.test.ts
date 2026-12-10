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

// The nearby push is handed to the worker through the queue. Tests have no
// Azurite, so the job helper and the push switch are replaced.
const { enqueueIncidentReported, push } = vi.hoisted(() => ({
  enqueueIncidentReported: vi.fn(),
  push: { on: false },
}));
vi.mock("../../packages/services/src/queue", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  enqueueIncidentReported,
}));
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
        headers: { "Content-Type": "application/json" },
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
    enqueueIncidentReported.mockReset();
    enqueueIncidentReported.mockResolvedValue(undefined);
    push.on = false;
    authMock.mockReset();
    authMock.mockResolvedValue({ user: { id: "reporter" } });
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
        headers: { "Content-Type": "application/json" },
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
    it("queues exactly one incident.reported job for the new report", async () => {
      push.on = true;

      const response = await report(validReport);

      expect(response.status).toBe(201);
      const { id } = await response.json();
      expect(enqueueIncidentReported).toHaveBeenCalledTimes(1);
      expect(enqueueIncidentReported).toHaveBeenCalledWith(id);
    });

    it("still answers 201 with the report saved when the queue fails", async () => {
      push.on = true;
      enqueueIncidentReported.mockRejectedValue(new Error("queue unreachable"));
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});

      try {
        const response = await report(validReport);

        expect(response.status).toBe(201);
        expect(await prisma.incident.count()).toBe(1);
        await vi.waitFor(() =>
          expect(logged).toHaveBeenCalledWith("incident-report-push-queue-error", expect.anything())
        );
      } finally {
        logged.mockRestore();
      }
    });

    it("queues nothing when push isn't configured", async () => {
      const response = await report(validReport);

      expect(response.status).toBe(201);
      expect(enqueueIncidentReported).not.toHaveBeenCalled();
    });

    it("queues nothing for a report that fails validation", async () => {
      push.on = true;

      const response = await report({ ...validReport, title: "" });

      expect(response.status).toBe(400);
      expect(enqueueIncidentReported).not.toHaveBeenCalled();
    });
  });

  it("returns the standard error shape without leaking a database failure", async () => {
    const broken = vi
      .spyOn(prisma.incident, "create")
      .mockRejectedValue(new Error("connect ECONNREFUSED 127.0.0.1:5432"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const response = await report(validReport);

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({
        error: { code: "INTERNAL_ERROR", message: "Something went wrong." },
      });
    } finally {
      broken.mockRestore();
      logged.mockRestore();
    }
  });
});

// Verification for the self-report flow:
// pnpm vitest run tests/integration/self-report.test.ts
