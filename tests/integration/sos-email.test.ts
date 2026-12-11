import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The dispatch round: docs/specs/alerts/sos-email.md
describe("SOS email dispatch", () => {
  let prisma: any;
  let triggerSosAlert: any;
  let dispatchSosAlert: any;
  let runSosEmailRound: any;

  // Every send succeeds unless a test replaces this.
  let send: any;
  const deps = () => ({ enabled: () => true, send, now: () => new Date() });

  const COORDS = { latitude: 40.7128, longitude: -74.006 };

  const addContact = (email: string | null, phoneNumber: string) =>
    prisma.emergencyContact.create({
      data: { firstName: "Avery", lastName: "Stone", phoneNumber, email, userId: "sos-user" },
    });

  const logs = (alertId: string) =>
    prisma.alertLog.findMany({ where: { alertId }, orderBy: { sentAt: "asc" } });

  beforeAll(async () => {
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;
    prisma = (await import("@project/db")).prisma;
    triggerSosAlert = (await import("@project/domain")).triggerSosAlert;
    const worker = await import("../../apps/worker/src/sos-email");
    dispatchSosAlert = worker.dispatchSosAlert;
    runSosEmailRound = worker.runSosEmailRound;
  });

  beforeEach(async () => {
    await prisma.alert.deleteMany();
    await prisma.user.deleteMany();
    await prisma.user.create({
      data: { id: "sos-user", name: "Alex Stone", email: "sos-user@example.com", password: "hashed" },
    });
    send = vi.fn(async () => ({ ok: true }));
  });

  it("emails every contact that has an address and settles each log SENT", async () => {
    await addContact("one@example.com", "+15550000010");
    await addContact("two@example.com", "+15550000011");
    const alert = await triggerSosAlert("sos-user", COORDS);

    const summary = await dispatchSosAlert(alert.id, deps());

    expect(summary).toEqual({ claimed: 2, sent: 2, failed: 0 });
    expect(send.mock.calls.map(([m]: any) => m.to).sort()).toEqual(["one@example.com", "two@example.com"]);
    const [message] = send.mock.calls[0];
    expect(message.subject).toBe("SOS from Alex Stone");
    expect(message.text).toContain("Alex Stone triggered an SOS in SafeWatch");
    expect(message.text).toContain("40.7128, -74.006");
    expect(message.text).toContain("call 911");
    expect(message.text).toContain("Replies to this message are not monitored.");
    expect((await logs(alert.id)).every((l: any) => l.status === "SENT")).toBe(true);
  });

  it("names nobody in the subject or lead when the user has no name", async () => {
    await prisma.user.update({ where: { id: "sos-user" }, data: { name: null } });
    await addContact("one@example.com", "+15550000010");
    const alert = await triggerSosAlert("sos-user", COORDS);

    await dispatchSosAlert(alert.id, deps());

    const [message] = send.mock.calls[0];
    expect(message.subject).toBe("SOS alert from a SafeWatch user");
    expect(message.text).toContain("Someone who listed you as an emergency contact");
  });

  it("fails a contact with no address without sending, and still emails the others", async () => {
    const reachable = await addContact("one@example.com", "+15550000010");
    await addContact(null, "+15550000011");
    const alert = await triggerSosAlert("sos-user", COORDS);

    const summary = await dispatchSosAlert(alert.id, deps());

    expect(summary).toEqual({ claimed: 2, sent: 1, failed: 1 });
    expect(send).toHaveBeenCalledTimes(1);
    const rows = await logs(alert.id);
    const sent = rows.find((l: any) => l.emergencyContactId === reachable.id);
    const failed = rows.find((l: any) => l.emergencyContactId !== reachable.id);
    expect(sent.status).toBe("SENT");
    expect(failed.status).toBe("FAILED");
    expect(failed.failureReason).toBe("no email address");
  });

  it("records the provider's reason when a send is rejected", async () => {
    await addContact("one@example.com", "+15550000010");
    const alert = await triggerSosAlert("sos-user", COORDS);
    send = vi.fn(async () => ({ ok: false, reason: "SMTP server answered 550." }));

    const summary = await dispatchSosAlert(alert.id, deps());

    expect(summary).toEqual({ claimed: 1, sent: 0, failed: 1 });
    const [row] = await logs(alert.id);
    expect(row.status).toBe("FAILED");
    expect(row.failureReason).toBe("SMTP server answered 550.");
  });

  it("sends nothing and leaves the logs PENDING when email is not configured", async () => {
    await addContact("one@example.com", "+15550000010");
    const alert = await triggerSosAlert("sos-user", COORDS);

    const summary = await dispatchSosAlert(alert.id, { ...deps(), enabled: () => false });

    expect(summary).toEqual({ claimed: 0, sent: 0, failed: 0 });
    expect(send).not.toHaveBeenCalled();
    expect((await logs(alert.id))[0].status).toBe("PENDING");
  });

  it("sends nothing the second time the same job arrives", async () => {
    await addContact("one@example.com", "+15550000010");
    const alert = await triggerSosAlert("sos-user", COORDS);

    await dispatchSosAlert(alert.id, deps());
    const again = await dispatchSosAlert(alert.id, deps());

    expect(again).toEqual({ claimed: 0, sent: 0, failed: 0 });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("sends one message when two rounds overlap on the same log", async () => {
    await addContact("one@example.com", "+15550000010");
    const alert = await triggerSosAlert("sos-user", COORDS);

    // Both rounds read the log as PENDING before either claims it: the
    // conditional claim is what keeps the contact from being emailed twice.
    const [first, second] = await Promise.all([
      dispatchSosAlert(alert.id, deps()),
      dispatchSosAlert(alert.id, deps()),
    ]);

    expect(send).toHaveBeenCalledTimes(1);
    expect(first.sent + second.sent).toBe(1);
    expect(first.claimed + second.claimed).toBe(1);
    expect((await logs(alert.id))[0].status).toBe("SENT");
  });

  it("fails a log whose alert is older than the staleness cap, unsent", async () => {
    await addContact("one@example.com", "+15550000010");
    const alert = await triggerSosAlert("sos-user", COORDS);
    const later = new Date(Date.now() + 20 * 60_000);

    const summary = await dispatchSosAlert(alert.id, { ...deps(), now: () => later });

    expect(summary).toEqual({ claimed: 1, sent: 0, failed: 1 });
    expect(send).not.toHaveBeenCalled();
    expect((await logs(alert.id))[0].failureReason).toBe("stale");
  });

  it("fails a log whose alert is no longer ACTIVE, unsent", async () => {
    await addContact("one@example.com", "+15550000010");
    const alert = await triggerSosAlert("sos-user", COORDS);
    await prisma.alert.update({ where: { id: alert.id }, data: { status: "CANCELLED" } });

    const summary = await dispatchSosAlert(alert.id, deps());

    expect(summary).toEqual({ claimed: 1, sent: 0, failed: 1 });
    expect(send).not.toHaveBeenCalled();
    expect((await logs(alert.id))[0].failureReason).toBe("alert CANCELLED");
  });

  it("sweeps at most 100 logs per round, oldest first", async () => {
    await prisma.emergencyContact.createMany({
      data: Array.from({ length: 120 }, (_, i) => ({
        firstName: "Avery",
        lastName: `Stone${i}`,
        phoneNumber: `+1555000${String(i).padStart(4, "0")}`,
        email: `contact${i}@example.com`,
        userId: "sos-user",
      })),
    });
    const alert = await triggerSosAlert("sos-user", COORDS);

    const first = await runSosEmailRound(deps());
    expect(first).toEqual({ claimed: 100, sent: 100, failed: 0 });

    const second = await runSosEmailRound(deps());
    expect(second).toEqual({ claimed: 20, sent: 20, failed: 0 });
    expect(await prisma.alertLog.count({ where: { alertId: alert.id, status: "SENT" } })).toBe(120);
  });

  it("picks up a log whose queue job was never delivered", async () => {
    await addContact("one@example.com", "+15550000010");
    const alert = await triggerSosAlert("sos-user", COORDS);

    const summary = await runSosEmailRound(deps());

    expect(summary).toEqual({ claimed: 1, sent: 1, failed: 0 });
    expect((await logs(alert.id))[0].status).toBe("SENT");
  });
});

// pnpm vitest run tests/integration/sos-email.test.ts