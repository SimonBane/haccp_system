import {
  pushSubscriptionInputSchema,
  type AppLocale,
  type PushSubscriptionInput,
} from "@haccp/shared";

const REMOVE_TIMEOUT_MS = 3_000;

type PushDeps = {
  register: (input: PushSubscriptionInput) => Promise<void>;
  remove: (endpoint: string) => Promise<void>;
};

// Null once the device is removed: whatever is still subscribing then came too late.
let latestRegistration: symbol | null = null;
let subscribing: Promise<PushSubscription> | null = null;

function usesKey(subscription: PushSubscription, vapidPublicKey: string) {
  const key = subscription.options.applicationServerKey;
  if (!key) {
    return false;
  }
  const base64 = btoa(String.fromCharCode(...new Uint8Array(key)));
  return (
    base64.replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "") ===
    vapidPublicKey
  );
}

async function subscribe(vapidPublicKey: string): Promise<PushSubscription> {
  const { pushManager } = await navigator.serviceWorker.ready;
  const existing = await pushManager.getSubscription();
  if (existing && !usesKey(existing, vapidPublicKey)) {
    // The browser refuses to subscribe with a new key while the old one is in use.
    await existing.unsubscribe();
  }

  return pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: vapidPublicKey,
  });
}

/** False without permission, which it never asks for, and when a later call replaced this one. */
export async function registerPushDevice({
  register,
  vapidPublicKey,
  locale,
}: Pick<PushDeps, "register"> & {
  vapidPublicKey: string;
  locale: AppLocale;
}): Promise<boolean> {
  if (Notification.permission !== "granted") {
    return false;
  }

  const registration = Symbol("registration");
  latestRegistration = registration;
  // Shared: two at once would make Chrome create two subscriptions, one of them dead.
  subscribing ??= subscribe(vapidPublicKey).finally(() => {
    subscribing = null;
  });
  const subscription = await subscribing;

  if (latestRegistration !== registration) {
    if (latestRegistration === null) {
      await subscription.unsubscribe();
    }
    return false;
  }

  await register(
    pushSubscriptionInputSchema.parse({ ...subscription.toJSON(), locale }),
  );
  return true;
}

async function closeShown(
  registration: ServiceWorkerRegistration,
): Promise<void> {
  for (const notification of await registration.getNotifications()) {
    notification.close();
  }
}

async function removeSubscription(
  { pushManager }: ServiceWorkerRegistration,
  remove: PushDeps["remove"],
): Promise<void> {
  const subscription = await pushManager.getSubscription();
  if (!subscription) {
    return;
  }
  // Either one alone stops the pushes, so neither waits for the other.
  await Promise.allSettled([
    subscription.unsubscribe(),
    remove(subscription.endpoint),
  ]);
}

async function clearDevice(remove: PushDeps["remove"]): Promise<void> {
  // Not `ready`: without a registration it never settles.
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) {
    return;
  }
  await Promise.allSettled([
    // The next person must not see what the one before was told.
    closeShown(registration),
    removeSubscription(registration, remove),
  ]);
}

/** Never rejects, and gives up waiting after `timeoutMs`: signing out must go on. */
export async function removePushDevice({
  remove,
  timeoutMs = REMOVE_TIMEOUT_MS,
}: Pick<PushDeps, "remove"> & { timeoutMs?: number }): Promise<void> {
  latestRegistration = null;

  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    clearDevice(remove).catch(() => undefined),
    new Promise((resolve) => {
      timer = setTimeout(resolve, timeoutMs);
    }),
  ]);
  clearTimeout(timer);
}
