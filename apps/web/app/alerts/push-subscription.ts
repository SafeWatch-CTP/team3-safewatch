/**
 * THE BROWSER SIDE OF PUSH NOTIFICATIONS
 * Spec: docs/specs/alerts/nearby-incident-push.md
 *
 * Permission, the service worker, the browser's subscription and the two
 * requests that tell the server about it. Every function resolves to a
 * PushStatus and never throws, so the control can't be left half-way.
 * The browser APIs come in through PushBrowser, which tests replace.
 */

export type PushState = "unsupported" | "unconfigured" | "denied" | "off" | "on";
export type PushStatus = { state: PushState; message?: string };

export const REQUEST_TIMEOUT_MS = 10_000;
const SERVICE_WORKER_URL = "/sw.js";

// The parts of the browser this module touches.
export interface BrowserSubscription {
  endpoint: string;
  options?: { applicationServerKey?: ArrayBuffer | null };
  toJSON(): { endpoint?: string; keys?: Record<string, string> };
  unsubscribe(): Promise<boolean>;
}
export interface BrowserPushManager {
  getSubscription(): Promise<BrowserSubscription | null>;
  subscribe(options: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }): Promise<BrowserSubscription>;
}
export interface PushBrowser {
  permission(): NotificationPermission;
  requestPermission(): Promise<NotificationPermission>;
  /** The push manager of an already registered worker, if any. Never registers. */
  existing(): Promise<BrowserPushManager | null>;
  /** Registers /sw.js if needed and waits until it is active. */
  register(): Promise<BrowserPushManager>;
}

/** The real browser, or null when it lacks service workers or the Push API. */
export function browserPush(): PushBrowser | null {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    return null;
  }
  return {
    permission: () => Notification.permission,
    requestPermission: () => Notification.requestPermission(),
    existing: async () => {
      const registration = await navigator.serviceWorker.getRegistration("/");
      return (registration?.pushManager as BrowserPushManager | undefined) ?? null;
    },
    register: async () => {
      await navigator.serviceWorker.register(SERVICE_WORKER_URL, { scope: "/" });
      const registration = await navigator.serviceWorker.ready;
      return registration.pushManager as BrowserPushManager;
    },
  };
}

const MESSAGES = {
  unsupported: "This browser can't receive push notifications.",
  unconfigured: "Push notifications aren't set up on this server.",
  denied:
    "Notifications are blocked for SafeWatch in this browser. Allow them in the browser's site settings, then turn this on.",
  dismissed: "Notifications weren't allowed, so push stays off.",
  failed: "Couldn't turn on push notifications in this browser. Try again.",
  unreadable: "Couldn't check this browser's push subscription. Try again.",
} as const;

/** The VAPID public key (base64url) as the bytes PushManager.subscribe wants. */
export function applicationServerKey(base64url: string): Uint8Array {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function sameKey(subscription: BrowserSubscription, publicKey: string): boolean {
  const current = subscription.options?.applicationServerKey;
  if (!current) return true; // the browser doesn't say; assume it is ours
  const expected = applicationServerKey(publicKey);
  const actual = new Uint8Array(current);
  return actual.length === expected.length && actual.every((byte, index) => byte === expected[index]);
}

type RequestResult = { ok: true } | { ok: false; status?: number; message: string };

async function request(method: "PUT" | "DELETE", body: unknown, timeoutMs: number): Promise<RequestResult> {
  let response: Response;
  try {
    response = await fetch("/api/v1/push/subscription", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      return { ok: false, message: "The server took too long to answer. Try again." };
    }
    return { ok: false, message: "Couldn't reach the server. Check your connection and try again." };
  }
  if (response.ok) return { ok: true };
  const answer = await response.json().catch(() => null);
  return {
    ok: false,
    status: response.status,
    message: answer?.error?.message ?? "Something went wrong. Try again.",
  };
}

function subscriptionBody(subscription: BrowserSubscription) {
  const json = subscription.toJSON();
  return { endpoint: json.endpoint ?? subscription.endpoint, keys: json.keys ?? {} };
}

// The states that hold before anything is asked of the user.
function precondition(browser: PushBrowser | null, publicKey: string | null): PushStatus | null {
  if (!browser) return { state: "unsupported", message: MESSAGES.unsupported };
  if (!publicKey) return { state: "unconfigured", message: MESSAGES.unconfigured };
  if (browser.permission() === "denied") return { state: "denied", message: MESSAGES.denied };
  return null;
}

/**
 * The state when the page loads. A subscription this browser already holds
 * is sent again, which refreshes only the owner’s keys. A different account
 * needs a fresh browser subscription.
 */
export async function readPushStatus(
  browser: PushBrowser | null,
  publicKey: string | null,
  timeoutMs = REQUEST_TIMEOUT_MS
): Promise<PushStatus> {
  const blocked = precondition(browser, publicKey);
  if (blocked) return blocked;
  if (browser!.permission() !== "granted") return { state: "off" };

  try {
    const subscription = await (await browser!.existing())?.getSubscription();
    if (!subscription) return { state: "off" };
    if (!sameKey(subscription, publicKey!)) {
      await subscription.unsubscribe();
      return { state: "off" };
    }
    const saved = await request("PUT", { ...subscriptionBody(subscription), refreshOnly: true }, timeoutMs);
    if (!saved.ok && saved.status === 404) {
      await subscription.unsubscribe();
      return { state: "off" };
    }
    // The browser is subscribed either way; a failed resync is retried on the next visit.
    return saved.ok ? { state: "on" } : { state: "on", message: saved.message };
  } catch {
    // Not a confirmed "off": the browser couldn't be asked. Turning on retries.
    return { state: "off", message: MESSAGES.unreadable };
  }
}

/** Asks for permission, subscribes this browser and tells the server. */
export async function turnOnPush(
  browser: PushBrowser | null,
  publicKey: string | null,
  timeoutMs = REQUEST_TIMEOUT_MS
): Promise<PushStatus> {
  const blocked = precondition(browser, publicKey);
  if (blocked) return blocked;

  const permission = await browser!.requestPermission().catch(() => "default" as const);
  if (permission === "denied") return { state: "denied", message: MESSAGES.denied };
  if (permission !== "granted") return { state: "off", message: MESSAGES.dismissed };

  let manager: BrowserPushManager;
  let subscription: BrowserSubscription;
  try {
    manager = await browser!.register();
    const existing = await manager.getSubscription();
    // An explicit opt-in always starts fresh, even after an account switch.
    // unsubscribe() resolves false when the subscription was already gone,
    // which is as good as done; only a rejection stops the opt-in.
    if (existing) await existing.unsubscribe();
    subscription = await manager.subscribe({
      userVisibleOnly: true, applicationServerKey: applicationServerKey(publicKey!),
    });
  } catch {
    return { state: "off", message: MESSAGES.failed };
  }

  const saved = await request("PUT", subscriptionBody(subscription), timeoutMs);
  if (saved.ok) {
    // An opt-in in another tab unsubscribes this one first; if its own
    // subscribe then failed, the browser holds nothing and this one is not on.
    // A lookup that fails can't tell, so it doesn't overrule the save.
    const current = await manager.getSubscription().catch(() => subscription);
    return current ? { state: "on" } : { state: "off", message: MESSAGES.failed };
  }
  // The server doesn't know this browser, so nothing would arrive: undo.
  await subscription.unsubscribe().catch(() => false);
  return { state: "off", message: saved.message };
}

/** Tells the server to stop, then unsubscribes this browser. */
export async function turnOffPush(browser: PushBrowser | null, timeoutMs = REQUEST_TIMEOUT_MS): Promise<PushStatus> {
  if (!browser) return { state: "unsupported", message: MESSAGES.unsupported };

  let subscription: BrowserSubscription | null | undefined;
  try {
    subscription = await (await browser.existing())?.getSubscription();
  } catch {
    // Unknown, not off: stay on so the user can try again.
    return { state: "on", message: MESSAGES.unreadable };
  }
  // Only a lookup that succeeded and found nothing means off.
  if (!subscription) return { state: "off" };

  const removed = await request("DELETE", { endpoint: subscription.endpoint }, timeoutMs);
  // 404: the server doesn't hold this browser for this user, so it is already off there.
  if (!removed.ok && removed.status !== 404) return { state: "on", message: removed.message };

  await subscription.unsubscribe().catch(() => false);
  return { state: "off" };
}
