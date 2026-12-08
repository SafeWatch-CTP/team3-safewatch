// SafeWatch service worker: shows nearby-incident pushes and opens the
// incident when one is tapped. Spec: docs/specs/alerts/nearby-incident-push.md
//
// Plain JavaScript served as-is from /sw.js; it is not bundled. Its scope is
// the whole site, but it handles only push events and never caches or
// intercepts requests.

self.addEventListener("install", () => {
  // A new version takes over without waiting for every tab to close.
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  // Control pages that are already open, so a tap can reuse one of them.
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    // An unreadable payload still shows something: every push must.
  }
  const title = typeof data.title === "string" && data.title ? data.title : "SafeWatch";
  const options = {
    body: typeof data.body === "string" ? data.body : "",
    icon: "/icons/bell.png",
    badge: "/icons/bell.png",
    data: { url: typeof data.url === "string" ? data.url : "/alerts" },
  };
  if (typeof data.tag === "string" && data.tag) options.tag = data.tag;
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url ?? "/alerts", self.location.origin);
  // Only ever open our own pages.
  if (target.origin !== self.location.origin) return;

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window" });
      for (const client of windows) {
        try {
          await client.focus();
          await client.navigate(target.href);
          return;
        } catch {
          // Not navigable from here; try the next one, then a new window.
        }
      }
      await self.clients.openWindow(target.href);
    })()
  );
});
