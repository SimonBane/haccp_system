import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerPushDevice, removePushDevice } from "@/lib/push/push-device";

const KEY = Buffer.alloc(65, 4).toString("base64url");
const OLD_KEY = Buffer.alloc(65, 5).toString("base64url");
const ENDPOINT = "https://fcm.googleapis.com/fcm/send/device";

/** The one subscription a browser holds, as the Push API describes it. */
function fakeBrowser({
  permission = "granted",
}: { permission?: NotificationPermission } = {}) {
  let current: PushSubscription | null = null;
  let count = 0;

  const requestPermission = vi.fn();
  const pushManager = {
    getSubscription: vi.fn(() => Promise.resolve(current)),
    subscribe: vi.fn(
      ({
        applicationServerKey,
      }: {
        applicationServerKey: string;
      }): Promise<PushSubscription> => {
        if (current && keyOf(current) !== applicationServerKey) {
          return Promise.reject(
            new DOMException("Different key", "InvalidStateError"),
          );
        }
        // The browser asks its push service, which takes a moment.
        return new Promise((resolve) => {
          setTimeout(() => {
            current ??= subscription(applicationServerKey);
            resolve(current);
          });
        });
      },
    ),
  };

  function keyOf(held: PushSubscription) {
    return Buffer.from(
      held.options.applicationServerKey as ArrayBuffer,
    ).toString("base64url");
  }

  function subscription(key: string): PushSubscription {
    const endpoint = `${ENDPOINT}-${++count}`;
    return {
      endpoint,
      options: {
        applicationServerKey: Uint8Array.from(Buffer.from(key, "base64url"))
          .buffer,
        userVisibleOnly: true,
      },
      toJSON: () => ({
        endpoint,
        expirationTime: null,
        keys: { p256dh: "p256dh", auth: "auth" },
      }),
      unsubscribe: vi.fn(() => {
        current = null;
        return Promise.resolve(true);
      }),
    } as unknown as PushSubscription;
  }

  const shown: { close: () => void }[] = [];
  const registration = {
    pushManager,
    getNotifications: (): Promise<{ close: () => void }[]> =>
      Promise.resolve([...shown]),
  };
  vi.stubGlobal("Notification", { permission, requestPermission });
  vi.stubGlobal("navigator", {
    serviceWorker: {
      ready: Promise.resolve(registration),
      getRegistration: () => Promise.resolve(registration),
    },
  });

  return {
    pushManager,
    registration,
    requestPermission,
    shown,
    show: () => {
      const notification = {
        close: () => void shown.splice(shown.indexOf(notification), 1),
      };
      shown.push(notification);
    },
    held: () => current,
    hold: (key: string) => (current = subscription(key)),
  };
}

const register = vi.fn();
const remove = vi.fn();

beforeEach(() => {
  register.mockReset().mockResolvedValue(undefined);
  remove.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function registerDevice(locale: "bg" | "en" = "bg") {
  return registerPushDevice({
    register,
    vapidPublicKey: KEY,
    locale,
  });
}

function input(endpoint: string, locale: "bg" | "en") {
  return { endpoint, keys: { p256dh: "p256dh", auth: "auth" }, locale };
}

describe("registerPushDevice", () => {
  it("subscribes and registers the device", async () => {
    const browser = fakeBrowser();

    await expect(registerDevice()).resolves.toBe(true);

    expect(browser.pushManager.subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: KEY,
    });
    expect(register.mock.calls).toEqual([[input(`${ENDPOINT}-1`, "bg")]]);
  });

  it("registers the existing subscription again with the current language", async () => {
    fakeBrowser();
    await registerDevice("bg");

    await registerDevice("en");

    expect(register.mock.calls).toEqual([
      [input(`${ENDPOINT}-1`, "bg")],
      [input(`${ENDPOINT}-1`, "en")],
    ]);
  });

  it("replaces a subscription made with another key", async () => {
    const browser = fakeBrowser();
    browser.hold(OLD_KEY);

    await expect(registerDevice()).resolves.toBe(true);

    expect(register.mock.calls).toEqual([[input(`${ENDPOINT}-2`, "bg")]]);
  });

  it.each(["default", "denied"] as const)(
    "does nothing without permission (%s), and never asks",
    async (permission) => {
      const browser = fakeBrowser({ permission });

      await expect(registerDevice()).resolves.toBe(false);

      expect(browser.requestPermission).not.toHaveBeenCalled();
      expect(browser.pushManager.subscribe).not.toHaveBeenCalled();
      expect(register).not.toHaveBeenCalled();
    },
  );

  it("fails when the server refuses the device", async () => {
    fakeBrowser();
    register.mockRejectedValue(new Error("403"));

    await expect(registerDevice()).rejects.toThrow("403");
  });

  it("subscribes once for two registrations at the same time, and the later one counts", async () => {
    const browser = fakeBrowser();

    await expect(
      Promise.all([registerDevice("bg"), registerDevice("en")]),
    ).resolves.toEqual([false, true]);

    expect(browser.pushManager.subscribe).toHaveBeenCalledTimes(1);
    expect(register.mock.calls).toEqual([[input(`${ENDPOINT}-1`, "en")]]);
  });

  it("keeps the next person's device when the one before left while subscribing", async () => {
    const browser = fakeBrowser();

    const before = registerDevice("bg");
    await removePushDevice({ remove });
    const next = registerDevice("en");

    await expect(Promise.all([before, next])).resolves.toEqual([false, true]);
    expect(register.mock.calls).toEqual([
      [input(browser.held()?.endpoint ?? "", "en")],
    ]);
  });

  it("leaves nothing behind when the person signs out meanwhile", async () => {
    const browser = fakeBrowser();

    const registering = registerDevice();
    await removePushDevice({ remove });

    await expect(registering).resolves.toBe(false);
    expect(browser.held()).toBeNull();
    expect(register).not.toHaveBeenCalled();
  });
});

describe("removePushDevice", () => {
  it("removes the device in the browser and on the server", async () => {
    const browser = fakeBrowser();
    browser.hold(KEY);

    await removePushDevice({ remove });

    expect(browser.held()).toBeNull();
    expect(remove.mock.calls).toEqual([[`${ENDPOINT}-1`]]);
  });

  it("asks the server for nothing when the device has no push", async () => {
    fakeBrowser();

    await removePushDevice({ remove });

    expect(remove).not.toHaveBeenCalled();
  });

  it("finishes within 3 seconds when the server never answers", async () => {
    vi.useFakeTimers();
    fakeBrowser().hold(KEY);
    remove.mockReturnValue(new Promise(() => undefined));
    const done = vi.fn();

    void removePushDevice({ remove }).then(done);
    await vi.advanceTimersByTimeAsync(2_999);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(done).toHaveBeenCalled();
  });

  it("shares the 3 seconds between a slow browser and a dead server", async () => {
    vi.useFakeTimers();
    const browser = fakeBrowser();
    const held = browser.hold(KEY);
    browser.pushManager.getSubscription.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(held), 2_000)),
    );
    remove.mockReturnValue(new Promise(() => undefined));
    const done = vi.fn();

    void removePushDevice({ remove }).then(done);
    await vi.advanceTimersByTimeAsync(3_000);

    expect(remove).toHaveBeenCalled();
    expect(done).toHaveBeenCalled();
  });

  it("still unsubscribes in the browser when the server refuses", async () => {
    const browser = fakeBrowser();
    browser.hold(KEY);
    remove.mockRejectedValue(new Error("403"));

    await expect(removePushDevice({ remove })).resolves.toBeUndefined();

    expect(browser.held()).toBeNull();
  });

  it.each([
    ["refuses", () => Promise.reject(new Error("AbortError"))],
    ["never answers", () => new Promise<boolean>(() => undefined)],
  ])(
    "still removes on the server when the browser %s",
    async (_case, unsubscribe) => {
      vi.useFakeTimers();
      const held = fakeBrowser().hold(KEY);
      held.unsubscribe = unsubscribe;

      const removing = removePushDevice({ remove });
      await vi.advanceTimersByTimeAsync(3_000);

      await expect(removing).resolves.toBeUndefined();
      expect(remove).toHaveBeenCalledTimes(1);
    },
  );

  it("takes the person's notifications off the screen, also without a subscription", async () => {
    const browser = fakeBrowser();
    browser.show();
    browser.show();

    await removePushDevice({ remove });

    expect(browser.shown).toEqual([]);
  });

  it.each([
    ["is missing", undefined],
    ["fails", () => Promise.reject(new Error("Refused"))],
    ["never answers", () => new Promise<never>(() => undefined)],
  ])(
    "still removes the device within 3 seconds when the list of shown ones %s",
    async (_case, getNotifications) => {
      vi.useFakeTimers();
      const browser = fakeBrowser();
      browser.hold(KEY);
      Object.assign(browser.registration, { getNotifications });
      const done = vi.fn();

      void removePushDevice({ remove }).then(done);
      await vi.advanceTimersByTimeAsync(3_000);

      expect(done).toHaveBeenCalled();
      expect(browser.held()).toBeNull();
      expect(remove).toHaveBeenCalledTimes(1);
    },
  );

  it("does nothing in a browser without service workers", async () => {
    vi.stubGlobal("navigator", {});

    await expect(removePushDevice({ remove })).resolves.toBeUndefined();
  });
});
