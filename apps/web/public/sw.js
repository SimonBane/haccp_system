/** No fetch handler: a passthrough SW is worse than none (disables navigation preload, hops every asset). */
self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

/** The same as WORKER_MESSAGE in src/lib/push/worker-message.ts; the test compares them. */
const MESSAGE = {
  OPEN: "open-notification",
  READY: "ready-for-notifications",
  RECEIVED: "notification-received",
};

/** The same as NOTIFICATION_PARAM in @haccp/shared. */
const NOTIFICATION_PARAM = "notification";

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
  app.postMessage({ type: MESSAGE.OPEN, id });
}

self.addEventListener("message", (event) => {
  const { type, id } = event.data ?? {};

  if (type === MESSAGE.READY && unopenedId) {
    sendToApp(event.source, unopenedId);
  }
  if (type === MESSAGE.RECEIVED && id === unopenedId) {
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
      NOTIFICATION_PARAM,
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

function addressOr(fallback, value) {
  const url = textOr(fallback, value);
  try {
    // Not URL.canParse: Safari 16 and Chrome 111 lack it, and nothing polyfills this file.
    new URL(url, self.location.origin);
    return url;
  } catch {
    return fallback;
  }
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    openFromTap(addressOr("/dashboard", event.notification.data?.url)),
  );
});
