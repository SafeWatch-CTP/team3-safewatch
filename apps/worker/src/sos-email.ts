// SOS to emergency contacts by email: docs/specs/alerts/sos-email.md
import {
  AlertLifecycleStatus,
  DeliveryChannel,
  DeliveryStatus,
  TargetAudience,
  prisma,
} from "@project/db";
import { log } from "@project/log";
import {
  emailEnabled,
  sendEmail,
  type EmailMessage,
  type EmailResult,
  type JobMessage,
} from "@project/services";

/** How often `pnpm dev` sweeps unsent logs. Production sweeps once per
 * scheduled execution instead (docs/adr/0018-worker-on-a-schedule.md). */
export const SOS_EMAIL_INTERVAL_MS = 60_000;

/** Logs settled per round, oldest first. */
export const DISPATCH_BATCH = 100;
/** Sends in flight at once. Each send's own 10 s timeouts live in the seam. */
export const DISPATCH_CONCURRENCY = 4;
/** An SOS older than this is never delivered: nobody's family hears about an emergency that ended. */
export const STALE_AFTER_MS = 15 * 60_000;

const MAX_FAILURE_REASON = 500;

// A contact gets this out of the blue, from an address they do not know, so the
// message opens by saying who and why: without that it reads as spam.
const LEAD = (name: string | null) =>
  name
    ? `${name} triggered an SOS in SafeWatch and listed you as an emergency contact.`
    : "Someone who listed you as an emergency contact triggered an SOS in SafeWatch.";

// A panicking relative should not have to work out what to do.
const WHAT_TO_DO =
  "Call them now if you can. If you cannot reach them, call 911 and give them the location above.";

// Nobody watches the From mailbox. Replies are possible, they just go nowhere.
const NOT_MONITORED = "Replies to this message are not monitored.";

export interface SosEmailDeps {
  enabled: () => boolean;
  send: (message: EmailMessage) => Promise<EmailResult>;
  now: () => Date;
}

// Lazily bound, so a test that replaces one module never touches the others.
const defaultDeps: SosEmailDeps = {
  enabled: () => emailEnabled(),
  send: (message) => sendEmail(message),
  now: () => new Date(),
};

export type SosEmailSummary = { claimed: number; sent: number; failed: number };

const LOG_SELECT = {
  id: true,
  alert: { select: { id: true, title: true, body: true, status: true, createdAt: true } },
  emergencyContact: { select: { email: true, user: { select: { name: true } } } },
} as const;

type PendingLog = {
  id: string;
  alert: { id: string; title: string; body: string; status: AlertLifecycleStatus; createdAt: Date };
  emergencyContact: { email: string | null; user: { name: string | null } } | null;
};

/**
 * The message one contact gets. No ids and no sender address: the seam adds
 * From. `alert.title` is left out on purpose, being the constant "SOS alert"
 * that the subject already carries; `alert.body` is the record the route wrote
 * and is quoted verbatim (docs/specs/alerts/trigger-sos.md).
 */
export function sosEmailFor(
  alert: { title: string; body: string },
  senderName: string | null,
  to: string
): EmailMessage {
  return {
    to,
    subject: senderName ? `SOS from ${senderName}` : "SOS alert from a SafeWatch user",
    text: [LEAD(senderName), "", alert.body, "", WHAT_TO_DO, "", NOT_MONITORED].join("\n"),
  };
}

/** One alert, from the queue. Only the id travels, so everything is re-read here. */
export async function dispatchSosAlert(
  alertId: string,
  deps: SosEmailDeps = defaultDeps
): Promise<SosEmailSummary> {
  if (!deps.enabled()) return { claimed: 0, sent: 0, failed: 0 };
  const logs = await prisma.alertLog.findMany({
    where: {
      alertId,
      channel: DeliveryChannel.EMAIL,
      status: DeliveryStatus.PENDING,
      alert: { audience: TargetAudience.EMERGENCY_CONTACTS },
    },
    orderBy: { sentAt: "asc" },
    select: LOG_SELECT,
  });
  return dispatch(logs, deps);
}

/** Every unsent log, oldest first: the backstop for a dropped or never-queued job. */
export async function runSosEmailRound(deps: SosEmailDeps = defaultDeps): Promise<SosEmailSummary> {
  if (!deps.enabled()) return { claimed: 0, sent: 0, failed: 0 };
  const logs = await prisma.alertLog.findMany({
    where: {
      channel: DeliveryChannel.EMAIL,
      status: DeliveryStatus.PENDING,
      alert: { audience: TargetAudience.EMERGENCY_CONTACTS },
    },
    orderBy: { sentAt: "asc" },
    take: DISPATCH_BATCH,
    select: LOG_SELECT,
  });
  const summary = await dispatch(logs, deps);
  if (summary.claimed > 0) log.info({ ...summary }, "sos email round done");
  return summary;
}

/** The queue handler: one `sos.triggered` message. */
export async function handleSosTriggered(msg: JobMessage, deps?: SosEmailDeps): Promise<SosEmailSummary> {
  if (typeof msg.alertId !== "string" || msg.alertId === "") {
    log.warn({ type: msg.type }, "sos email: job has no alertId — discarding");
    return { claimed: 0, sent: 0, failed: 0 };
  }
  return dispatchSosAlert(msg.alertId, deps);
}

async function dispatch(logs: PendingLog[], deps: SosEmailDeps): Promise<SosEmailSummary> {
  const summary: SosEmailSummary = { claimed: 0, sent: 0, failed: 0 };
  await inPool(logs, DISPATCH_CONCURRENCY, async (row) => {
    try {
      const outcome = await deliver(row, deps);
      if (outcome === "skipped") return;
      summary.claimed++;
      if (outcome === "sent") summary.sent++;
      else summary.failed++;
    } catch (err) {
      // One contact's failure never stops the others.
      summary.claimed++;
      summary.failed++;
      log.error({ err: String(err), logId: row.id }, "sos email: delivery failed");
    }
  });
  return summary;
}

// Runs `task` over `items` with at most `limit` in flight.
async function inPool<T>(items: T[], limit: number, task: (item: T) => Promise<void>) {
  let next = 0;
  const lane = async () => {
    while (next < items.length) await task(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
}

async function deliver(row: PendingLog, deps: SosEmailDeps): Promise<"sent" | "failed" | "skipped"> {
  // Checked per log rather than in the query, so a cancelled alert's logs are
  // settled instead of sitting PENDING forever.
  if (row.alert.status !== AlertLifecycleStatus.ACTIVE) {
    return (await settleUnsent(row.id, `alert ${row.alert.status}`)) ? "failed" : "skipped";
  }
  if (deps.now().getTime() - row.alert.createdAt.getTime() > STALE_AFTER_MS) {
    return (await settleUnsent(row.id, "stale")) ? "failed" : "skipped";
  }
  // Email is optional on a contact, so this one may be unreachable.
  const to = row.emergencyContact?.email?.trim();
  if (!to) {
    return (await settleUnsent(row.id, "no email address")) ? "failed" : "skipped";
  }

  // The claim: PENDING -> SENDING, still filtered on PENDING. No row updated
  // means another round took it, and only a claimed log is ever sent.
  const claim = await prisma.alertLog.updateMany({
    where: { id: row.id, status: DeliveryStatus.PENDING },
    data: { status: DeliveryStatus.SENDING },
  });
  if (claim.count === 0) return "skipped";

  const result = await deps.send(sosEmailFor(row.alert, row.emergencyContact?.user.name ?? null, to));
  if (result.ok) {
    await prisma.alertLog.update({ where: { id: row.id }, data: { status: DeliveryStatus.SENT } });
    return "sent";
  }
  await prisma.alertLog.update({
    where: { id: row.id },
    data: { status: DeliveryStatus.FAILED, failureReason: result.reason.slice(0, MAX_FAILURE_REASON) },
  });
  return "failed";
}

// FAILED without sending, and only from PENDING, so two overlapping rounds
// settle it once.
async function settleUnsent(id: string, reason: string): Promise<boolean> {
  const settled = await prisma.alertLog.updateMany({
    where: { id, status: DeliveryStatus.PENDING },
    data: { status: DeliveryStatus.FAILED, failureReason: reason.slice(0, MAX_FAILURE_REASON) },
  });
  return settled.count > 0;
}

/**
 * The dev loop. index.ts polls the queue, so a dispatched job is the fast
 * path; this is the backstop for a message that was never queued or was
 * dropped, which is what once.ts does per execution in production.
 */
export function startSosEmailLoop() {
  const tick = async () => {
    // Scheduled in finally, like the expiry loop: a failed round is logged
    // and the loop keeps running.
    try {
      await runSosEmailRound();
    } catch (err) {
      log.error({ err: String(err) }, "sos email round failed - will retry");
    } finally {
      setTimeout(tick, SOS_EMAIL_INTERVAL_MS);
    }
  };
  void tick();
}
