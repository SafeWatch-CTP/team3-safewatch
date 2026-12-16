import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applicationServerKey,
  readPushStatus,
  turnOffPush,
  turnOnPush,
  type BrowserSubscription,
  type PushBrowser,
} from "../../apps/web/app/alerts/push-subscription";
import { vapidKeys } from "../support/vapid";

// The browser side of push: docs/specs/alerts/nearby-incident-push.md
const KEY = vapidKeys().publicKey;
const OTHER_KEY = vapidKeys().publicKey;

function fakeSubscription(key = KEY): BrowserSubscription & { unsubscribe: ReturnType<typeof vi.fn> } {
  const endpoint = "https://push.test/browser-1";
  return {
    endpoint,
    options: { applicationServerKey: applicationServerKey(key).buffer as ArrayBuffer },
    toJSON: () => ({ endpoint, keys: { p256dh: "BNcR", auth: "tBHI" } }),
    unsubscribe: vi.fn(async () => true),
  };
}

function fakeBrowser({
  permission = "default" as NotificationPermission,
  answer = "granted" as NotificationPermission,
  existing = null as BrowserSubscription | null,
} = {}) {
  let current = existing;
  const manager = {
    getSubscription: vi.fn(async () => current),
    subscribe: vi.fn(async () => {
      current = fakeSubscription();
      return current;
    }),
  };
  const browser: PushBrowser = {
    permission: () => permission,
    requestPermission: vi.fn(async () => answer),
    existing: vi.fn(async () => (existing ? manager : null)),
    register: vi.fn(async () => manager),
  };
  return { browser, manager };
}

function stubFetch(status = 200, body: unknown = {}) {
  const fetchMock = vi.fn(async () =>
    status === 204 ? new Response(null, { status }) : Response.json(body, { status })
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const sent = (fetchMock: ReturnType<typeof stubFetch>) =>
  fetchMock.mock.calls.map(([url, init]: any) => [init.method, url, JSON.parse(init.body)]);

describe("push subscription (browser side)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("turnOnPush", () => {
    it("asks, subscribes with the server's key, and sends the subscription", async () => {
      const fetchMock = stubFetch(200, { endpoint: "https://push.test/browser-1" });
      const { browser, manager } = fakeBrowser();

      await expect(turnOnPush(browser, KEY)).resolves.toEqual({ state: "on" });

      expect(manager.subscribe).toHaveBeenCalledWith({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey(KEY),
      });
      expect(sent(fetchMock)).toEqual([
        [
          "PUT",
          "/api/v1/push/subscription",
          { endpoint: "https://push.test/browser-1", keys: { p256dh: "BNcR", auth: "tBHI" } },
        ],
      ]);
    });

    it("stays usable when permission is denied: no subscription, no request", async () => {
      const fetchMock = stubFetch();
      const { browser, manager } = fakeBrowser({ answer: "denied" });

      const status = await turnOnPush(browser, KEY);

      expect(status.state).toBe("denied");
      expect(status.message).toMatch(/blocked/);
      expect(manager.subscribe).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("stays off when the prompt is dismissed", async () => {
      const fetchMock = stubFetch();
      const { browser } = fakeBrowser({ answer: "default" });

      expect((await turnOnPush(browser, KEY)).state).toBe("off");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("does not prompt again once the site is blocked", async () => {
      const { browser } = fakeBrowser({ permission: "denied" });

      expect((await turnOnPush(browser, KEY)).state).toBe("denied");
      expect(browser.requestPermission).not.toHaveBeenCalled();
    });

    it("undoes the browser subscription when the server refuses it", async () => {
      stubFetch(500, { error: { code: "INTERNAL_ERROR", message: "Something went wrong." } });
      const { browser, manager } = fakeBrowser();

      await expect(turnOnPush(browser, KEY)).resolves.toEqual({ state: "off", message: "Something went wrong." });

      const subscription = await manager.getSubscription();
      expect(subscription!.unsubscribe).toHaveBeenCalled();
    });

    it("reads off when another tab drops the subscription while it is being saved", async () => {
      const { browser, manager } = fakeBrowser();
      vi.stubGlobal("fetch", vi.fn(async () => {
        // The other tab unsubscribes this browser, then its own subscribe fails.
        manager.getSubscription.mockResolvedValue(null);
        return Response.json({ endpoint: "https://push.test/browser-1" });
      }));

      await expect(turnOnPush(browser, KEY)).resolves.toEqual({
        state: "off",
        message: "Couldn't turn on push notifications in this browser. Try again.",
      });
    });

    it("stays on when the browser can't be asked again after the save", async () => {
      stubFetch();
      const { browser, manager } = fakeBrowser();
      manager.subscribe.mockImplementation(async () => {
        manager.getSubscription.mockRejectedValue(new Error("InvalidStateError"));
        return fakeSubscription();
      });

      await expect(turnOnPush(browser, KEY)).resolves.toEqual({ state: "on" });
    });

    it("replaces a subscription made with another VAPID key", async () => {
      stubFetch();
      const stale = fakeSubscription(OTHER_KEY);
      const { browser, manager } = fakeBrowser({ existing: stale });

      expect((await turnOnPush(browser, KEY)).state).toBe("on");
      expect(stale.unsubscribe).toHaveBeenCalled();
      expect(manager.subscribe).toHaveBeenCalled();
    });

    it("subscribes afresh when the old subscription was already gone", async () => {
      stubFetch();
      const gone = fakeSubscription();
      gone.unsubscribe.mockResolvedValue(false);
      const { browser, manager } = fakeBrowser({ existing: gone });

      await expect(turnOnPush(browser, KEY)).resolves.toEqual({ state: "on" });
      expect(manager.subscribe).toHaveBeenCalled();
    });

    it("stays off when the old subscription can't be removed", async () => {
      const fetchMock = stubFetch();
      const stuck = fakeSubscription();
      stuck.unsubscribe.mockRejectedValue(new Error("InvalidStateError"));
      const { browser, manager } = fakeBrowser({ existing: stuck });

      await expect(turnOnPush(browser, KEY)).resolves.toEqual({ state: "off", message: "Couldn't turn on push notifications in this browser. Try again." });
      expect(manager.subscribe).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("says why when the browser can't do push or the server isn't set up", async () => {
      expect((await turnOnPush(null, KEY)).state).toBe("unsupported");
      const { browser } = fakeBrowser();
      expect((await turnOnPush(browser, null)).state).toBe("unconfigured");
      expect(browser.requestPermission).not.toHaveBeenCalled();
    });
  });

  describe("turnOffPush", () => {
    it("tells the server, then unsubscribes the browser", async () => {
      const fetchMock = stubFetch(204);
      const subscription = fakeSubscription();
      const { browser } = fakeBrowser({ permission: "granted", existing: subscription });

      await expect(turnOffPush(browser)).resolves.toEqual({ state: "off" });

      expect(sent(fetchMock)).toEqual([
        ["DELETE", "/api/v1/push/subscription", { endpoint: "https://push.test/browser-1" }],
      ]);
      expect(subscription.unsubscribe).toHaveBeenCalled();
    });

    it("treats 404 as already off on the server", async () => {
      stubFetch(404, { error: { code: "NOT_FOUND", message: "Push subscription not found." } });
      const subscription = fakeSubscription();
      const { browser } = fakeBrowser({ permission: "granted", existing: subscription });

      expect((await turnOffPush(browser)).state).toBe("off");
      expect(subscription.unsubscribe).toHaveBeenCalled();
    });

    it("stays on and retryable when the browser's subscription can't be read", async () => {
      const fetchMock = stubFetch(204);
      const { browser } = fakeBrowser({ permission: "granted", existing: fakeSubscription() });
      browser.existing = vi.fn(async () => {
        throw new Error("InvalidStateError");
      });

      await expect(turnOffPush(browser)).resolves.toEqual({
        state: "on",
        message: "Couldn't check this browser's push subscription. Try again.",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("stays on, still subscribed, when the server can't be told", async () => {
      stubFetch(500, { error: { code: "INTERNAL_ERROR", message: "Something went wrong." } });
      const subscription = fakeSubscription();
      const { browser } = fakeBrowser({ permission: "granted", existing: subscription });

      await expect(turnOffPush(browser)).resolves.toEqual({ state: "on", message: "Something went wrong." });
      expect(subscription.unsubscribe).not.toHaveBeenCalled();
    });
  });

  describe("readPushStatus", () => {
    it("refreshes only an owned subscription", async () => {
      const fetchMock = stubFetch();
      const { browser } = fakeBrowser({ permission: "granted", existing: fakeSubscription() });

      await expect(readPushStatus(browser, KEY)).resolves.toEqual({ state: "on" });
      expect(sent(fetchMock).map(([method]) => method)).toEqual(["PUT"]);
    });

    it("retires an unowned browser subscription before a fresh opt-in", async () => {
      const fetchMock = stubFetch(404, {});
      const existing = fakeSubscription();
      const { browser } = fakeBrowser({ permission: "granted", existing });
      expect((await readPushStatus(browser, KEY)).state).toBe("off");
      expect(sent(fetchMock)[0]?.[2]).toMatchObject({ refreshOnly: true });
      expect(existing.unsubscribe).toHaveBeenCalled();
    });

    it("drops a subscription made with another key and reads off", async () => {
      const fetchMock = stubFetch();
      const stale = fakeSubscription(OTHER_KEY);
      const { browser } = fakeBrowser({ permission: "granted", existing: stale });

      await expect(readPushStatus(browser, KEY)).resolves.toEqual({ state: "off" });
      expect(stale.unsubscribe).toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("says so when the browser's subscription can't be read, rather than claiming off", async () => {
      const fetchMock = stubFetch();
      const { browser } = fakeBrowser({ permission: "granted", existing: fakeSubscription() });
      browser.existing = vi.fn(async () => {
        throw new Error("InvalidStateError");
      });

      const status = await readPushStatus(browser, KEY);

      expect(status).toEqual({ state: "off", message: "Couldn't check this browser's push subscription. Try again." });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("reads off without a request before permission is granted", async () => {
      const fetchMock = stubFetch();
      const { browser } = fakeBrowser({ permission: "default" });

      await expect(readPushStatus(browser, KEY)).resolves.toEqual({ state: "off" });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  it("decodes the base64url VAPID key to the 65-byte uncompressed point", () => {
    const bytes = applicationServerKey(KEY);
    expect(bytes).toHaveLength(65);
    expect(bytes[0]).toBe(0x04);
    expect(Buffer.from(bytes).toString("base64url")).toBe(KEY);
  });
});
