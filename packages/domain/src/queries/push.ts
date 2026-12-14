import { randomUUID } from "node:crypto";
import { prisma } from "@project/db";
import type { PushSubscriptionInput } from "../zod_schemas/push";

// Push subscriptions: docs/specs/alerts/nearby-incident-push.md

// Refresh-only requests must never claim an unknown browser on page load.
export async function savePushSubscription(userId: string, input: PushSubscriptionInput) {
  const { endpoint, keys } = input;
  if (input.refreshOnly) {
    const { count } = await prisma.pushSubscription.updateMany({
      where: { userId, endpoint }, data: { p256dh: keys.p256dh, auth: keys.auth },
    });
    return count ? { endpoint } : null;
  }

  // The unique index arbitrates simultaneous claims. A foreign conflict
  // changes nothing and receives the same acknowledgment as a new endpoint.
  await prisma.$executeRaw`
    INSERT INTO "PushSubscription" ("id", "userId", "endpoint", "p256dh", "auth", "updatedAt")
    VALUES (${randomUUID()}, ${userId}, ${endpoint}, ${keys.p256dh}, ${keys.auth}, NOW())
    ON CONFLICT ("endpoint") DO UPDATE
    SET "p256dh" = EXCLUDED."p256dh", "auth" = EXCLUDED."auth", "updatedAt" = NOW()
    WHERE "PushSubscription"."userId" = EXCLUDED."userId"`;
  return { endpoint };
}

/** Deletes the endpoint only if this user owns it. False means unknown or foreign. */
export async function removePushSubscription(userId: string, endpoint: string): Promise<boolean> {
  const { count } = await prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
  return count > 0;
}
