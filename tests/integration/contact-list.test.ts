import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../packages/auth/src/auth", () => ({
  auth: async () => ({ user: { phoneNumber: "+15550000001", id: "contact-owner" } }),
}));

// Scoping rule from docs/specs/contact-management.md: GET returns the current
// user's contacts and only those — another user's contact never appears.
describe("listing emergency contacts", () => {
  let prisma: typeof import("@project/db").prisma;
  let route: typeof import("../../apps/web/app/api/v1/contacts/route");

  const valid = {
    firstName: "Avery",
    lastName: "Stone",
    phoneNumber: "+15550000099",
    email: "avery@example.com",
    relationship: "SPOUSE" as const,
    isPrimary: false,
  };

  beforeAll(async () => {
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;

    prisma = (await import("@project/db")).prisma;
    route = await import("../../apps/web/app/api/v1/contacts/route");
  });

  beforeEach(async () => {
    await prisma.emergencyContact.deleteMany();
    await prisma.user.deleteMany();
    await prisma.user.createMany({
      data: [
        { id: "contact-owner", email: "owner@example.com", phoneNumber: "+15550000001" },
        { id: "other-user", email: "other@example.com", phoneNumber: "+15550000002" },
      ],
    });
  });

  const giveContact = (userId: string, overrides: Partial<typeof valid>) =>
    prisma.emergencyContact.create({
      data: { ...valid, userId, ...overrides },
    });

  it("returns only the current user's contacts", async () => {
    const mine = await giveContact("contact-owner", {
      firstName: "Mine",
      phoneNumber: "+15550000010",
    });
    await giveContact("other-user", {
      firstName: "Theirs",
      phoneNumber: "+15550000099",
    });

    const response = await route.GET();
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toHaveLength(1);
    expect(payload[0].id).toBe(mine.id);
    expect(JSON.stringify(payload)).not.toContain("+15550000099");
    expect(JSON.stringify(payload)).not.toContain("Theirs");
  });
});
