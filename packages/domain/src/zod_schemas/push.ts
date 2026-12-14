import { z } from "zod";

// Push subscriptions: docs/specs/alerts/nearby-incident-push.md
// No @project/db import: safe to bundle for the browser.

export const MAX_PUSH_ENDPOINT_LENGTH = 2048;
const MAX_PUSH_KEY_LENGTH = 256;

const endpoint = z
  .string({ required_error: "endpoint is required.", invalid_type_error: "endpoint must be a string." })
  .max(MAX_PUSH_ENDPOINT_LENGTH, `endpoint must be at most ${MAX_PUSH_ENDPOINT_LENGTH} characters.`)
  .url("endpoint must be a URL.")
  .refine((value) => value.startsWith("https://"), "endpoint must be an https URL.");

// What PushSubscription.toJSON() gives: base64url, unpadded in practice.
const key = (name: string) =>
  z
    .string({ required_error: `${name} is required.`, invalid_type_error: `${name} must be a string.` })
    .min(1, `${name} is required.`)
    .max(MAX_PUSH_KEY_LENGTH, `${name} must be at most ${MAX_PUSH_KEY_LENGTH} characters.`)
    .regex(/^[A-Za-z0-9_-]+={0,2}$/, `${name} must be base64url.`);

export const pushSubscriptionSchema = z.object({
  endpoint,
  refreshOnly: z.boolean().optional(),
  keys: z.object(
    { p256dh: key("keys.p256dh"), auth: key("keys.auth") },
    { required_error: "keys is required.", invalid_type_error: "keys must be an object." }
  ),
});

export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

export const pushUnsubscribeSchema = z.object({ endpoint });

export type PushUnsubscribeInput = z.infer<typeof pushUnsubscribeSchema>;
