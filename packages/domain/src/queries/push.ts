import { prisma } from "@project/db";
import type { PushSubscriptionInput } from "../zod_schemas/push";

// Push subscriptions: docs/specs/alerts/nearby-incident-push.md

/**
 * Stores this browser's subscription for the user. Keyed by endpoint: an
 * endpoint already stored gets the new keys and moves to this user, so a
 * browser delivers to at most one user.
 */
export async function savePushSubscription(userId: string, input: PushSubscriptionInput) {
  const { endpoint, keys } = input;
  await prisma.pushSubscription.upsert({
    where: { endpoint },
    create: { userId, endpoint, p256dh: keys.p256dh, auth: keys.auth },
    update: { userId, p256dh: keys.p256dh, auth: keys.auth },
  });
  return { endpoint };
}

/** Deletes the endpoint only if this user owns it. False means unknown or foreign. */
export async function removePushSubscription(userId: string, endpoint: string): Promise<boolean> {
  const { count } = await prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
  return count > 0;
}
