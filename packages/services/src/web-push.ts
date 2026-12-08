// Web Push seam: docs/adr/0017-web-push-notifications.md
//
// Off (all three variables unset) is the local default: nobody can subscribe
// and the worker sends nothing. All three set and valid turns it on.
// Anything in between is a configuration error that /api/health reports.
import { createECDH } from "node:crypto";
import webpush from "web-push";

const PUBLIC_KEY_ENV = "WEB_PUSH_PUBLIC_KEY";
const PRIVATE_KEY_ENV = "WEB_PUSH_PRIVATE_KEY";
const SUBJECT_ENV = "WEB_PUSH_SUBJECT";

// How long a push service holds a push for a browser that is offline. The
// alert's row in /alerts outlives it.
const TTL_SECONDS = 60 * 60;
const SEND_TIMEOUT_MS = 10_000;

type Vapid = { subject: string; publicKey: string; privateKey: string };

// The browsers' push services. The worker POSTs to whatever endpoint a
// browser gave us, so anything else is refused, before it is stored and again
// before it is sent: an endpoint is never a way to make the worker call an
// arbitrary host. Standard port only.
const PUSH_SERVICE_HOSTS = ["fcm.googleapis.com", "updates.push.services.mozilla.com"];
const PUSH_SERVICE_HOST_SUFFIXES = [".push.apple.com", ".notify.windows.com"];

/** True when the endpoint is an https URL on a known browser push service. */
export function isPushServiceEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port !== "" || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_SERVICE_HOSTS.includes(host) || PUSH_SERVICE_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

export type WebPushHealth =
  | { source: "off"; status: "ok" }
  | { source: "web-push"; status: "configured" | "error" };

/** One browser's subscription, as stored. */
export type PushTarget = { endpoint: string; p256dh: string; auth: string };

/** What the service worker receives (apps/web/public/sw.js). */
export type PushPayload = { title: string; body: string; url: string; tag: string };

export type PushResult = { ok: true } | { ok: false; gone: boolean; reason: string };

function env(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

// null when push is off; throws when the configuration is partial or invalid.
function readVapid(): Vapid | null {
  const publicKey = env(PUBLIC_KEY_ENV);
  const privateKey = env(PRIVATE_KEY_ENV);
  const subject = env(SUBJECT_ENV);
  if (!publicKey && !privateKey && !subject) return null;
  if (!publicKey || !privateKey || !subject) {
    throw new Error(`Set all of ${PUBLIC_KEY_ENV}, ${PRIVATE_KEY_ENV} and ${SUBJECT_ENV}, or none.`);
  }
  // Signs a throwaway header: web-push validates the subject and both keys
  // the same way it will when sending, and nothing leaves the process.
  webpush.getVapidHeaders("https://push.invalid", subject, publicKey, privateKey, "aes128gcm");
  // Each key is valid on its own; they must also be one pair, or every
  // browser subscribes with a key our signatures don't match.
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(Buffer.from(privateKey, "base64url"));
  if (ecdh.getPublicKey().toString("base64url") !== publicKey.replace(/=+$/, "")) {
    throw new Error(`${PUBLIC_KEY_ENV} is not the public half of ${PRIVATE_KEY_ENV}.`);
  }
  return { subject, publicKey, privateKey };
}

export function webPushEnabled(): boolean {
  try {
    return readVapid() !== null;
  } catch {
    return false;
  }
}

/** The VAPID public key browsers subscribe with, or null when push is off or misconfigured. */
export function webPushPublicKey(): string | null {
  try {
    return readVapid()?.publicKey ?? null;
  } catch {
    return null;
  }
}

export function webPushHealth(): WebPushHealth {
  try {
    return readVapid() ? { source: "web-push", status: "configured" } : { source: "off", status: "ok" };
  } catch {
    return { source: "web-push", status: "error" };
  }
}

/**
 * Sends one push. Never throws: every outcome is a PushResult. `gone` means
 * the push service says the subscription no longer exists (404/410), or the
 * endpoint is not a known push service, so the caller should delete it.
 */
export async function sendWebPush(target: PushTarget, payload: PushPayload): Promise<PushResult> {
  // Stored before the allow-list existed, or by a path that skipped it: drop it.
  if (!isPushServiceEndpoint(target.endpoint)) {
    return { ok: false, gone: true, reason: "Endpoint is not a known push service." };
  }
  let vapidDetails: Vapid | null;
  try {
    vapidDetails = readVapid();
  } catch {
    vapidDetails = null;
  }
  if (!vapidDetails) return { ok: false, gone: false, reason: "Push is not configured." };

  try {
    await webpush.sendNotification(
      { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
      JSON.stringify(payload),
      { vapidDetails, TTL: TTL_SECONDS, urgency: "high", timeout: SEND_TIMEOUT_MS }
    );
    return { ok: true };
  } catch (err) {
    if (err instanceof webpush.WebPushError) {
      const gone = err.statusCode === 404 || err.statusCode === 410;
      return { ok: false, gone, reason: `Push service answered ${err.statusCode}.` };
    }
    // Includes a subscription whose keys can't be encrypted for: the
    // message, not the stack, so no key material lands in a log.
    return { ok: false, gone: false, reason: err instanceof Error ? err.message : "Push could not be sent." };
  }
}
