import { describe, expect, it, vi } from "vitest";
import { isPushServiceEndpoint, sendWebPush } from "../../packages/services/src/web-push";

// Push endpoints the worker may call: docs/adr/0017-web-push-notifications.md
describe("push service endpoints", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/QGx",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
  ])("accepts %s", (endpoint) => {
    expect(isPushServiceEndpoint(endpoint)).toBe(true);
  });

  it.each([
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com:8443/fcm/send/abc",
    "https://user:pw@fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com.evil.example/x",
    "https://evilpush.apple.com/x",
    "https://169.254.169.254/latest/meta-data",
    "not a url",
  ])("refuses %s", (endpoint) => {
    expect(isPushServiceEndpoint(endpoint)).toBe(false);
  });

  it("sendWebPush refuses an unknown host without any network request, and marks it for deletion", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const result = await sendWebPush(
      { endpoint: "https://internal.service.local/hook", p256dh: "k", auth: "a" },
      { title: "t", body: "b", url: "/", tag: "x" }
    );
    expect(result).toEqual({ ok: false, gone: true, reason: "Endpoint is not a known push service." });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
