/** No fetch handler: a passthrough SW is worse than none (disables navigation preload, hops every asset). */
self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

function textOr(fallback, value) {
  return typeof value === "string" && value ? value : fallback;
}

async function showPush(event) {
  try {
    const push = event.data.json();
    await self.registration.showNotification(textOr("SafeCheck", push.title), {
      body: textOr(undefined, push.body),
      tag: textOr(undefined, push.tag),
      lang: textOr(undefined, push.lang),
      icon: "/icons/icon-192x192.png",
      data: { url: push.url },
    });
  } catch {
    // Something must show: Apple cancels the subscription of an app that stays silent.
    await self.registration.showNotification("SafeCheck");
  }
}

self.addEventListener("push", (event) => {
  event.waitUntil(showPush(event));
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
  const url = textOr("/dashboard", event.notification.data?.url);
  event.waitUntil(
    openFromTap(URL.canParse(url, self.location.origin) ? url : "/dashboard"),
  );
});
