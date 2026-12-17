import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { authMock, removeGeoEntry } = vi.hoisted(() => ({
  authMock: vi.fn(),
  removeGeoEntry: vi.fn(),
}));

// Old enough on any date the suite runs.
const ADULT = "1990-06-01";

vi.mock("../../packages/auth/src/auth", () => ({
  auth: authMock,
}));

vi.mock("../../packages/redis/src/index.ts", () => ({ removeGeoEntry }));

describe("user profile completion", () => {
  let prisma: any;
  let PATCH: any;

  const updateProfile = (body: unknown) =>
    PATCH(
      new Request("http://localhost/api/user/profile", {
        method: "PATCH",
        headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    );

  beforeAll(async () => {
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;
    const dbModule = await import("@project/db");
    const routeModule = await import("../../apps/web/app/api/user/profile/route");

    prisma = dbModule.prisma;
    PATCH = routeModule.PATCH;
  });

  beforeEach(async () => {
    await prisma.user.deleteMany();
    await prisma.user.create({
      data: {
        id: "profile-user",
        email: "profile-user@example.com",
        name: "GitHub Name",
      },
    });
    await prisma.user.create({
      data: {
        id: "other-profile-user",
        email: "other-profile-user@example.com",
        phoneNumber: "+15550000002",
      },
    });
    authMock.mockResolvedValue({ user: { id: "profile-user" } });
  });

  it.each([undefined, "invalid", "https://other.example"])(
    "denies profile edits with missing, invalid or different configured origin %s", async (url) => {
      vi.stubEnv("AUTH_URL", url);
      try {
        expect((await updateProfile({ name: "New", phoneNumber: "+15550000003", birthDate: ADULT })).status).toBe(403);
        expect(await prisma.user.findUnique({ where: { id: "profile-user" } })).toMatchObject({
          name: "GitHub Name", phoneNumber: null,
        });
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  it("updates only the signed-in user's profile", async () => {
    const response = await updateProfile({
      name: "Updated Name",
      phoneNumber: "+15550000003",
      birthDate: ADULT,
      userId: "other-profile-user",
    });

    expect(response.status).toBe(200);
    expect(await prisma.user.findUnique({ where: { id: "profile-user" } })).toMatchObject({
      name: "Updated Name",
      phoneNumber: "+15550000003",
      ageScreenedAt: expect.any(Date),
    });
    expect(await prisma.user.findUnique({ where: { id: "other-profile-user" } })).toMatchObject({
      name: null,
      phoneNumber: "+15550000002",
      ageScreenedAt: null,
    });
  });

  it("returns a conflict without changing the user when the phone is taken", async () => {
    const response = await updateProfile({
      name: "Updated Name",
      phoneNumber: "+15550000002",
      birthDate: ADULT,
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "CONFLICT" },
    });
    expect(await prisma.user.findUnique({ where: { id: "profile-user" } })).toMatchObject({
      name: "GitHub Name",
      phoneNumber: null,
    });
  });

  it("rejects invalid profile data", async () => {
    const response = await updateProfile({ name: "", phoneNumber: "abc" });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
  });

  it("requires a session", async () => {
    authMock.mockResolvedValueOnce(null);

    const response = await updateProfile({
      name: "Updated Name",
      phoneNumber: "+15550000003",
      birthDate: ADULT,
    });

    expect(response.status).toBe(401);
    expect(await prisma.user.findUnique({ where: { id: "profile-user" } })).toMatchObject({
      name: "GitHub Name",
      phoneNumber: null,
    });
  });

  it("returns not found if the session user no longer exists", async () => {
    authMock.mockResolvedValueOnce({ user: { id: "deleted-user" } });

    const response = await updateProfile({
      name: "Updated Name",
      phoneNumber: "+15550000003",
      birthDate: ADULT,
    });

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      error: { code: "NOT_FOUND" },
    });
  });

  // docs/specs/auth/github-oauth.md: the date-of-birth question.
  describe("the date-of-birth question", () => {
    const TODAY = new Date("2026-12-16T12:00:00Z");
    const answer = (birthDate: unknown) =>
      updateProfile({ name: "Updated Name", phoneNumber: "+15550000003", birthDate });
    const profileUser = () => prisma.user.findUnique({ where: { id: "profile-user" } });

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(TODAY);
    });
    afterEach(() => vi.useRealTimers());

    it("saves a user whose thirteenth birthday is today, and keeps only when they answered", async () => {
      const response = await answer("2013-12-16");

      expect(response.status).toBe(200);
      const user = await profileUser();
      expect(user).toMatchObject({ phoneNumber: "+15550000003", ageScreenedAt: TODAY });
      // No column holds the date, in any form.
      expect(JSON.stringify(user)).not.toContain("2013-12-16");
    });

    it("refuses a user whose thirteenth birthday is tomorrow, deletes the account and marks the browser", async () => {
      await prisma.account.create({
        data: { userId: "profile-user", type: "oauth", provider: "github", providerAccountId: "gh-1" },
      });
      await prisma.session.create({
        data: { userId: "profile-user", sessionToken: "token-1", expires: new Date("2027-01-01") },
      });

      const response = await answer("2013-12-17");

      expect(response.status).toBe(403);
      const body = await response.json();
      expect(body).toEqual({ error: { code: "NOT_ELIGIBLE", message: "Sign-up couldn't be completed." } });
      expect(JSON.stringify(body)).not.toMatch(/\d/);
      expect(await profileUser()).toBeNull();
      expect(await prisma.account.count({ where: { userId: "profile-user" } })).toBe(0);
      expect(await prisma.session.count({ where: { userId: "profile-user" } })).toBe(0);

      const cookie = response.headers.get("set-cookie") ?? "";
      expect(cookie).toMatch(/^safewatch-age-block=1;/);
      expect(cookie).toContain("Max-Age=86400");
      expect(cookie).toContain("HttpOnly");
      expect(cookie).toContain("SameSite=Lax");
    });

    it("sets no mark and deletes nothing for an answer of 13 or older", async () => {
      const response = await answer(ADULT);

      expect(response.status).toBe(200);
      expect(response.headers.get("set-cookie")).toBeNull();
      expect(await profileUser()).not.toBeNull();
    });

    describe("deleting an account with history", () => {
      // An account that completed its profile, then answers again under 13.
      // It has every kind of row the deletion owns, and other users have rows
      // that sit beside them and must survive.
      beforeEach(async () => {
        removeGeoEntry.mockReset().mockResolvedValue(1);
        // Alerts, incidents and cleanup rows outlive the users the outer
        // beforeEach deletes.
        await prisma.geoCleanup.deleteMany();
        await prisma.alert.deleteMany();
        await prisma.incident.deleteMany();

        await prisma.user.update({
          where: { id: "profile-user" },
          data: { phoneNumber: "+15550000009", ageScreenedAt: TODAY },
        });
        const contact = await prisma.emergencyContact.create({
          data: { userId: "profile-user", firstName: "Mo", lastName: "M", phoneNumber: "5550001", email: "mo@example.com" },
        });
        const otherContact = await prisma.emergencyContact.create({
          data: { userId: "other-profile-user", firstName: "Ot", lastName: "O", phoneNumber: "5550002" },
        });
        // The SOS it sent: tied to it only through its contact's delivery log.
        await prisma.alert.create({
          data: {
            id: "its-sos", title: "SOS alert", body: "SOS triggered. Last known location: 40.7, -74",
            audience: "EMERGENCY_CONTACTS", severity: "EMERGENCY",
            logs: { create: { emergencyContactId: contact.id, channel: "EMAIL" } },
          },
        });
        await prisma.alert.create({
          data: {
            id: "other-sos", title: "SOS alert", body: "someone else's",
            audience: "EMERGENCY_CONTACTS", severity: "EMERGENCY",
            logs: { create: { emergencyContactId: otherContact.id, channel: "EMAIL" } },
          },
        });
        // The report it filed, with an alert and another user's mark on it.
        await prisma.incident.create({
          data: { id: "its-report", title: "Fallen tree", severity: "LOW", latitude: 40.7, longitude: -74, reporterId: "profile-user" },
        });
        await prisma.incidentMark.create({ data: { incidentId: "its-report", userId: "other-profile-user", answer: "STILL_THERE" } });
        // An official incident it answered, and an alert it received about it.
        await prisma.incident.create({
          data: { id: "official", title: "Water main", severity: "MEDIUM", latitude: 40.7, longitude: -74, source: "nyc311" },
        });
        await prisma.incidentMark.create({ data: { incidentId: "official", userId: "profile-user", answer: "STILL_THERE" } });
        await prisma.alert.create({
          data: { id: "area-alert", title: "Water main", body: "nearby", incidentId: "official", logs: { create: { userId: "profile-user" } } },
        });
        await prisma.pushSubscription.create({
          data: { userId: "profile-user", endpoint: "https://push.example/1", p256dh: "k", auth: "a" },
        });
      });

      it("deletes every row the account owns or created, and nothing of anyone else's", async () => {
        const response = await answer("2013-12-17");

        expect(response.status).toBe(403);
        expect(await profileUser()).toBeNull();
        expect(await prisma.emergencyContact.count({ where: { userId: "profile-user" } })).toBe(0);
        expect(await prisma.pushSubscription.count({ where: { userId: "profile-user" } })).toBe(0);
        expect(await prisma.alertLog.count({ where: { userId: "profile-user" } })).toBe(0);
        expect(await prisma.incidentMark.count({ where: { userId: "profile-user" } })).toBe(0);
        expect(await prisma.alert.findUnique({ where: { id: "its-sos" } })).toBeNull();
        expect(await prisma.incident.findUnique({ where: { id: "its-report" } })).toBeNull();

        expect(await prisma.alert.findUnique({ where: { id: "other-sos" } })).not.toBeNull();
        expect(await prisma.alert.findUnique({ where: { id: "area-alert" } })).not.toBeNull();
        expect(await prisma.incident.findUnique({ where: { id: "official" } })).not.toBeNull();
        expect(await prisma.emergencyContact.count({ where: { userId: "other-profile-user" } })).toBe(1);

        // A deleted report takes other users' answers on it with it.
        expect(await prisma.incidentMark.count({ where: { incidentId: "its-report" } })).toBe(0);
        expect(await prisma.incidentMark.count({ where: { userId: "other-profile-user" } })).toBe(0);

        expect(removeGeoEntry).toHaveBeenCalledWith("USER_LOCATION", "profile-user");
        expect(removeGeoEntry).toHaveBeenCalledWith("INCIDENT", "its-report");
        expect(removeGeoEntry).toHaveBeenCalledTimes(2);
        // Every removal Redis confirmed: nothing is left for the worker.
        expect(await prisma.geoCleanup.count()).toBe(0);
      });

      it("still deletes the account and marks the browser when Redis is down", async () => {
        removeGeoEntry.mockRejectedValue(new Error("redis down"));

        const response = await answer("2013-12-17");

        expect(response.status).toBe(403);
        expect(response.headers.get("set-cookie")).toMatch(/^safewatch-age-block=1;/);
        expect(await profileUser()).toBeNull();
        expect(await prisma.incident.findUnique({ where: { id: "its-report" } })).toBeNull();

        // Every removal stays recorded, for the worker to retry.
        const left = await prisma.geoCleanup.findMany({ orderBy: { kind: "asc" }, select: { kind: true, member: true, attempts: true } });
        expect(left).toEqual([
          { kind: "USER_LOCATION", member: "profile-user", attempts: 1 },
          { kind: "INCIDENT", member: "its-report", attempts: 1 },
        ]);
      });

      it("deletes an SOS whose contact was deleted before the answer", async () => {
        const { triggerSosAlert } = await import("../../packages/domain/src/queries/alerts");
        const { deleteEmergencyContact } = await import("../../packages/domain/src/queries/contacts");
        // The fixture's SOS is active, and one SOS at a time is the rule.
        await prisma.alert.delete({ where: { id: "its-sos" } });
        const sos = await triggerSosAlert("profile-user", { latitude: 40.7, longitude: -74 });
        const contact = await prisma.emergencyContact.findFirstOrThrow({ where: { userId: "profile-user" } });
        await deleteEmergencyContact("profile-user", contact.id);
        // Its delivery log went with the contact: nothing but the sender ties it to the account.
        expect(await prisma.alertLog.count({ where: { alertId: sos.id } })).toBe(0);

        const response = await answer("2013-12-17");

        expect(response.status).toBe(403);
        expect(await prisma.alert.findUnique({ where: { id: sos.id } })).toBeNull();
        expect(await prisma.alert.findUnique({ where: { id: "other-sos" } })).not.toBeNull();
      });
    });

    const RANGE = "Enter a date between 1 January 1900 and today.";

    it.each([
      ["a date in the future", "2026-12-17", RANGE],
      ["a date before 1900", "1899-12-31", RANGE],
      ["an impossible date", "2013-02-30", RANGE],
      ["no date", undefined, "Date of birth is required"],
    ])("answers 400 to %s and saves nothing", async (_label, birthDate, message) => {
      const response = await answer(birthDate);

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "VALIDATION_ERROR", message },
      });
      expect(await profileUser()).toMatchObject({ phoneNumber: null, ageScreenedAt: null });
    });
  });
});
