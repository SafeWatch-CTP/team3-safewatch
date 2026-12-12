import {
  prisma,
  AlertSeverity,
  AlertLifecycleStatus,
  TargetAudience,
  DeliveryChannel,
  DeliveryStatus,
  type IncidentCategory,
} from "@project/db";
import {
  NoEmergencyContactsError,
  SosAlreadyActiveError,
  type TriggerSosAlertInput,
} from "../zod_schemas/alerts";

/**
 * An SOS belongs to the user whose contacts it was addressed to: the Alert
 * table holds no sender, so every SOS query reaches the user through the logs
 * and their owning contact, never through a client-supplied id.
 * docs/specs/alerts/sos-resolve.md
 */
const sosOf = (userId: string) => ({
  severity: AlertSeverity.EMERGENCY,
  audience: TargetAudience.EMERGENCY_CONTACTS,
  logs: { some: { emergencyContact: { userId } } },
});

// What the dial needs to offer the right action, and nothing more.
const ACTIVE_SOS_FIELDS = { id: true, body: true, createdAt: true } as const;

/** The user's unresolved SOS, or null. At most one can exist. */
export async function findActiveSosAlert(userId: string) {
  return prisma.alert.findFirst({
    where: { ...sosOf(userId), status: AlertLifecycleStatus.ACTIVE },
    orderBy: { createdAt: "desc" },
    select: ACTIVE_SOS_FIELDS,
  });
}

/**
 * Mark the user's own SOS resolved. Returns null when no SOS of theirs has
 * that id, so the route can answer 404 without saying which part was wrong.
 * Resolving an alert that is not ACTIVE changes nothing and still succeeds: a
 * retried request must not fail. docs/specs/alerts/sos-resolve.md
 */
export async function resolveSosAlert(userId: string, alertId: string) {
  const alert = await prisma.alert.findFirst({
    where: { ...sosOf(userId), id: alertId },
    select: { ...ACTIVE_SOS_FIELDS, status: true },
  });

  if (!alert) return null;
  if (alert.status !== AlertLifecycleStatus.ACTIVE) return alert;

  // Only the status is written. An unsent log is settled by the worker, which
  // already refuses to send for an alert that is not ACTIVE and records
  // `alert RESOLVED` as the reason. docs/specs/alerts/sos-email.md
  return prisma.alert.update({
    where: { id: alert.id },
    data: { status: AlertLifecycleStatus.RESOLVED },
    select: { ...ACTIVE_SOS_FIELDS, status: true },
  });
}

export async function triggerSosAlert(userId: string, input: TriggerSosAlertInput) {
  return prisma.$transaction(async (tx) => {
    // Checked before the contact list, and before any write: one SOS at a time
    // per user, whatever the caller. docs/specs/alerts/sos-resolve.md
    const active = await tx.alert.findFirst({
      where: { ...sosOf(userId), status: AlertLifecycleStatus.ACTIVE },
      select: { id: true },
    });

    if (active) {
      throw new SosAlreadyActiveError();
    }

    const contacts = await tx.emergencyContact.findMany({
      where: { userId },
      select: { id: true },
    });

    if (contacts.length === 0) {
      throw new NoEmergencyContactsError();
    }

    const coordinates = `${input.latitude}, ${input.longitude}`;
    const body = [
      `SOS triggered. Last known location: ${coordinates}`,
      `https://maps.google.com/?q=${input.latitude},${input.longitude}`,
      input.message,
    ]
      .filter(Boolean)
      .join("\n");

    return tx.alert.create({
      data: {
        title: "SOS alert",
        body,
        status: AlertLifecycleStatus.ACTIVE,
        severity: AlertSeverity.EMERGENCY,
        audience: TargetAudience.EMERGENCY_CONTACTS,
        logs: {
          create: contacts.map((contact) => ({
            emergencyContactId: contact.id,
            channel: DeliveryChannel.EMAIL,
            status: DeliveryStatus.PENDING,
          })),
        },
      },
      include: {
        logs: {
          select: { id: true, emergencyContactId: true, channel: true, status: true },
        },
      },
    });
  });
}

// The /alerts feed: docs/specs/alerts/alert-feed.md
export const ALERT_FEED_DAYS = 7; // the widest window the screen offers
export const ALERT_FEED_LIMIT = 200;

export type AlertFeedType = "SOS" | Exclude<IncidentCategory, "UNCATEGORIZED">;

export interface AlertFeedEntry {
  id: string;
  title: string;
  body: string;
  severity: AlertSeverity;
  type: AlertFeedType;
  /** ISO 8601, AlertLog.sentAt. */
  receivedAt: string;
}

/**
 * The alerts that reached this user in the last seven days, newest first, at
 * most ALERT_FEED_LIMIT. Only the user's own AlertLog rows: logs addressed to
 * emergency contacts or to other users are never read.
 */
export async function listAlertFeed(userId: string, now: Date): Promise<AlertFeedEntry[]> {
  const since = new Date(now.getTime() - ALERT_FEED_DAYS * 24 * 60 * 60_000);
  const logs = await prisma.alertLog.findMany({
    where: { userId, sentAt: { gte: since } },
    orderBy: [{ sentAt: "desc" }, { id: "desc" }],
    take: ALERT_FEED_LIMIT,
    select: {
      id: true,
      sentAt: true,
      alert: {
        select: { title: true, body: true, severity: true, incident: { select: { category: true } } },
      },
    },
  });

  return logs.map(({ id, sentAt, alert }) => {
    const category = alert.incident?.category;
    return {
      id,
      title: alert.title,
      body: alert.body,
      severity: alert.severity,
      // No incident behind it means the user raised it.
      type: category === undefined ? "SOS" : category === "UNCATEGORIZED" ? "OTHER" : category,
      receivedAt: sentAt.toISOString(),
    };
  });
}
