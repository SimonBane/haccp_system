/** No fetch handler: a passthrough SW is worse than none (disables navigation preload, hops every asset). */
self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

function readPush(event) {
  // Safari reads the push itself: it passes a notification and no data.
  if (event.notification) {
    return event.notification;
  }
  try {
    return event.data?.json()?.notification ?? {};
  } catch {
    return {};
  }
}

self.addEventListener("push", (event) => {
  const { title, body, navigate, tag, lang } = readPush(event);

  // Always something visible: Apple cancels the subscription of an app that stays silent.
  event.waitUntil(
    self.registration.showNotification(title || "SafeCheck", {
      body,
      tag,
      lang,
      icon: "/icons/icon-192x192.png",
      // Not as `navigate`: the browser would open it itself and reload the open app.
      data: { url: navigate || "/dashboard" },
    }),
  );
});

/** A tap the app has not confirmed: while it loads, nobody there is listening yet. */
let unopenedId = null;

function sendToApp(app, id) {
  app.postMessage({ type: "open-notification", id });
}

self.addEventListener("message", (event) => {
  const { type, id } = event.data ?? {};

  if (type === "ready-for-notifications" && unopenedId) {
    sendToApp(event.source, unopenedId);
  }
  if (type === "notification-received" && id === unopenedId) {
    unopenedId = null;
  }
});

async function openFromTap(url) {
  const windows = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  const app = windows.find((client) =>
    new URL(client.url).pathname.includes("/dashboard"),
  );

  if (app) {
    const id = new URL(url, self.location.origin).searchParams.get(
      "notification",
    );
    if (id) {
      unopenedId = id;
      sendToApp(app, id);
    }
    await app.focus().catch(() => undefined);
    return;
  }

  const [other] = windows;
  if (other) {
    try {
      const opened = await other.navigate(url);
      await opened?.focus().catch(() => undefined);
      return;
    } catch {
      // Not controlled by this worker, so it can't be navigated from here.
    }
  }
  await self.clients.openWindow(url);
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openFromTap(event.notification.data?.url ?? "/dashboard"));
});
