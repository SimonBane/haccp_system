import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { beforeEach, describe, expect, it, vi } from "vitest";

const SCRIPT = readFileSync(
  new URL("../../../public/sw.js", import.meta.url),
  "utf8",
);
const ORIGIN = "https://app.example.com";
const ID = "0197a1b2-0000-7000-8000-000000000001";
const LINK = `${ORIGIN}/en/dashboard?notification=${ID}`;

const PUSHED = {
  title: "Test notification",
  body: "Push works",
  navigate: LINK,
  tag: ID,
  lang: "en",
};

type Listener = (event: unknown) => void;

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
let showNotification: ReturnType<typeof vi.fn>;
let openNewWindow: ReturnType<typeof vi.fn>;

beforeEach(() => {
  listeners = new Map();
  windows = [];
  showNotification = vi.fn(() => Promise.resolve());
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
  runInContext(SCRIPT, createContext({ self, URL }));
});

async function dispatch(type: string, event: Record<string, unknown>) {
  const pending: Promise<unknown>[] = [];
  listeners.get(type)?.({
    ...event,
    waitUntil: (promise: Promise<unknown>) => pending.push(promise),
  });
  await Promise.all(pending);
}

function pushData(text: string) {
  return { data: { json: () => JSON.parse(text) as unknown } };
}

async function tap(url = LINK) {
  const close = vi.fn();
  await dispatch("notificationclick", {
    notification: { data: { url }, close },
  });
  return { close };
}

const shown = {
  body: PUSHED.body,
  tag: ID,
  lang: "en",
  icon: "/icons/icon-192x192.png",
  data: { url: LINK },
};

describe("a push", () => {
  it("shows the title and text, tagged with the notification's id", async () => {
    await dispatch(
      "push",
      pushData(JSON.stringify({ web_push: 8030, notification: PUSHED })),
    );

    expect(showNotification.mock.calls).toEqual([[PUSHED.title, shown]]);
  });

  it("shows the notification Safari has already read, which comes without data", async () => {
    await dispatch("push", { data: null, notification: PUSHED });

    expect(showNotification.mock.calls).toEqual([[PUSHED.title, shown]]);
  });

  it.each([
    ["no data", { data: null }],
    ["text that is not JSON", pushDataThatThrows()],
    ["null", pushData("null")],
    ["no notification", pushData("{}")],
  ])("shows something for %s", async (_case, event) => {
    await dispatch("push", event);

    expect(showNotification.mock.calls).toEqual([
      ["SafeCheck", expect.objectContaining({ data: { url: "/dashboard" } })],
    ]);
  });
});

function pushDataThatThrows() {
  return {
    data: {
      json: () => {
        throw new SyntaxError("Unexpected token");
      },
    },
  };
}

describe("a tap", () => {
  it("hands the notification to the open app without reloading it", async () => {
    const app = openWindow("/dashboard/checks/new");
    windows = [openWindow("/sign-in"), app];

    const { close } = await tap();

    expect(close).toHaveBeenCalled();
    expect(app.postMessage.mock.calls).toEqual([
      [{ type: "open-notification", id: ID }],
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

  it("only focuses the open app when the push had no id", async () => {
    const app = openWindow("/dashboard");
    windows = [app];

    await tap("/dashboard");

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
      data: { type: "ready-for-notifications" },
      source: client,
    });
    return client.postMessage.mock.calls;
  }

  it("reaches the app once it is ready", async () => {
    windows = [openWindow("/dashboard")];
    await tap();

    await expect(ready()).resolves.toEqual([
      [{ type: "open-notification", id: ID }],
    ]);
  });

  it("is not repeated once the app has received it", async () => {
    windows = [openWindow("/dashboard")];
    await tap();
    await dispatch("message", {
      data: { type: "notification-received", id: ID },
      source: windows[0],
    });

    await expect(ready()).resolves.toEqual([]);
  });

  it("says nothing without a tap", async () => {
    await expect(ready()).resolves.toEqual([]);
  });
});
