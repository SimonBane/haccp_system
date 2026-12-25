import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { NOTIFICATION_PARAM } from "@haccp/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WORKER_MESSAGE } from "./worker-message";

const SCRIPT = readFileSync(
  new URL("../../../public/sw.js", import.meta.url),
  "utf8",
);
const ORIGIN = "https://app.example.com";
const ID = "0197a1b2-0000-7000-8000-000000000001";
const LINK = `${ORIGIN}/en/dashboard?${NOTIFICATION_PARAM}=${ID}`;

/** The shape that apps/api/src/core/push/push-payload.test.ts pins. */
const PUSHED = {
  title: "Test notification",
  body: "Push works",
  url: LINK,
  tag: ID,
  lang: "en",
};

/** As in Safari 16 and Chrome 111: Next's polyfills don't reach this file. */
const OlderURL = Object.assign(class extends URL {}, { canParse: undefined });

type Listener = (event: unknown) => void;
type ShownNotification = { title: string; [option: string]: unknown };
type ShowNotification = (
  title: string,
  options?: { data?: unknown },
) => Promise<void>;

function openWindow(path: string) {
  const client = {
    url: `${ORIGIN}${path}`,
    focus: vi.fn(() => Promise.resolve(client)),
    navigate: vi.fn(() => Promise.resolve(client as unknown)),
    postMessage: vi.fn(),
  };
  return client;
}

let listeners: Map<string, Listener>;
let windows: ReturnType<typeof openWindow>[];
let shown: ShownNotification[];
let showNotification: ReturnType<typeof vi.fn<ShowNotification>>;
let openNewWindow: ReturnType<typeof vi.fn>;

beforeEach(() => {
  listeners = new Map();
  windows = [];
  shown = [];
  showNotification = vi.fn<ShowNotification>((title, options) => {
    shown.push({ title, ...options });
    return Promise.resolve();
  });
  openNewWindow = vi.fn(() => Promise.resolve(null));
  const self = {
    addEventListener: (type: string, listener: Listener) =>
      listeners.set(type, listener),
    location: new URL("/sw.js", ORIGIN),
    registration: { showNotification },
    clients: {
      matchAll: () => Promise.resolve(windows),
      openWindow: openNewWindow,
    },
  };
  runInContext(SCRIPT, createContext({ self, URL: OlderURL }));
});

async function dispatch(type: string, event: Record<string, unknown>) {
  const pending: Promise<unknown>[] = [];
  listeners.get(type)?.({
    ...event,
    waitUntil: (promise: Promise<unknown>) => pending.push(promise),
  });
  await Promise.all(pending);
}

async function push(text: string) {
  await dispatch("push", {
    data: { json: () => JSON.parse(text) as unknown },
  });
}

/** Taps what the push really showed. */
async function tap(changes: Record<string, unknown> = {}) {
  await push(JSON.stringify({ ...PUSHED, ...changes }));
  const close = vi.fn();
  await dispatch("notificationclick", { notification: { ...shown[0], close } });
  return { close };
}

describe("a push", () => {
  it("shows the title and text, tagged with the notification's id", async () => {
    await push(JSON.stringify(PUSHED));

    expect(shown).toEqual([
      {
        title: PUSHED.title,
        body: PUSHED.body,
        tag: ID,
        lang: "en",
        icon: "/icons/icon-192x192.png",
        data: { url: LINK },
      },
    ]);
  });

  it("shows something without any data", async () => {
    await dispatch("push", { data: null });

    expect(shown).toMatchObject([{ title: "SafeCheck" }]);
  });

  it.each([
    ["text that is not JSON", "Hello"],
    ["empty text", ""],
    ["null", "null"],
    ["a list", "[]"],
    ["nothing we know", "{}"],
    ["an empty title", '{"title":""}'],
    [
      "wrong types",
      '{"title":{"a":1},"body":[1],"url":7,"tag":{},"lang":false}',
    ],
  ])("shows something for %s", async (_case, text) => {
    await push(text);

    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ title: "SafeCheck" });
    expect(shown[0]?.body).toBeUndefined();
  });

  it("shows something when the browser refuses our options", async () => {
    showNotification.mockRejectedValueOnce(
      new TypeError("Options are not valid"),
    );

    await push(JSON.stringify(PUSHED));

    expect(shown).toEqual([{ title: "SafeCheck" }]);
  });
});

describe("a tap", () => {
  it("hands the notification to the open app without reloading it", async () => {
    const app = openWindow("/dashboard/checks/new");
    windows = [openWindow("/sign-in"), app];

    const { close } = await tap();

    expect(close).toHaveBeenCalled();
    expect(app.postMessage.mock.calls).toEqual([
      [{ type: WORKER_MESSAGE.OPEN, id: ID }],
    ]);
    expect(app.focus).toHaveBeenCalledTimes(1);
    expect(app.navigate).not.toHaveBeenCalled();
    expect(windows[0]?.navigate).not.toHaveBeenCalled();
    expect(openNewWindow).not.toHaveBeenCalled();
  });

  it("tells the open app even when it may not be focused", async () => {
    const app = openWindow("/dashboard");
    app.focus.mockRejectedValue(new Error("InvalidAccessError"));
    windows = [app];

    await tap();

    expect(app.postMessage).toHaveBeenCalledTimes(1);
    expect(openNewWindow).not.toHaveBeenCalled();
  });

  it.each([
    ["missing", undefined],
    ["not text", 7],
    ["not an address", "http://"],
  ])("opens the app when the link is %s", async (_case, url) => {
    await tap({ url });

    expect(openNewWindow.mock.calls).toEqual([["/dashboard"]]);
  });

  it("opens the app from a notification shown without options", async () => {
    showNotification.mockRejectedValueOnce(new TypeError("Refused"));

    await tap();

    expect(openNewWindow.mock.calls).toEqual([["/dashboard"]]);
  });

  it("only focuses the open app when the push had no id", async () => {
    const app = openWindow("/dashboard");
    windows = [app];

    await tap({ url: "/dashboard" });

    expect(app.focus).toHaveBeenCalledTimes(1);
    expect(app.postMessage).not.toHaveBeenCalled();
  });

  it("navigates a window of ours that is not in the app", async () => {
    const landing = openWindow("/en");
    windows = [landing];

    await tap();

    expect(landing.navigate.mock.calls).toEqual([[LINK]]);
    expect(landing.focus).toHaveBeenCalledTimes(1);
    expect(openNewWindow).not.toHaveBeenCalled();
  });

  it("opens a new window when navigating ours is refused", async () => {
    const landing = openWindow("/en");
    landing.navigate.mockRejectedValue(new TypeError("Not controlled"));
    windows = [landing];

    await tap();

    expect(openNewWindow.mock.calls).toEqual([[LINK]]);
  });

  it("opens a new window when none is open", async () => {
    await tap();

    expect(openNewWindow.mock.calls).toEqual([[LINK]]);
  });
});

describe("a tap while the app is still loading", () => {
  async function ready(client = openWindow("/dashboard")) {
    await dispatch("message", {
      data: { type: WORKER_MESSAGE.READY },
      source: client,
    });
    return client.postMessage.mock.calls;
  }

  it("reaches the app once it is ready", async () => {
    windows = [openWindow("/dashboard")];
    await tap();

    await expect(ready()).resolves.toEqual([
      [{ type: WORKER_MESSAGE.OPEN, id: ID }],
    ]);
  });

  it("is not repeated once the app has received it", async () => {
    windows = [openWindow("/dashboard")];
    await tap();
    await dispatch("message", {
      data: { type: WORKER_MESSAGE.RECEIVED, id: ID },
      source: windows[0],
    });

    await expect(ready()).resolves.toEqual([]);
  });

  it("says nothing without a tap", async () => {
    await expect(ready()).resolves.toEqual([]);
  });
});
