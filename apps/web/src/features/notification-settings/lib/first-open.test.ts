import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  firstOpenAnswer,
  runWhenQuiet,
  shouldAskOnFirstOpen,
} from "./first-open";

const DUE = {
  installed: true,
  permission: "default",
  enabled: true,
  answered: false,
} as const;

describe("shouldAskOnFirstOpen", () => {
  it("asks in the installed app on a device that was never asked", () => {
    expect(shouldAskOnFirstOpen(DUE)).toBe(true);
  });

  it.each([
    ["in a browser tab", { installed: false }],
    ["where the device can't ask", { permission: null }],
    ["once it was allowed", { permission: "granted" }],
    ["once it was blocked", { permission: "denied" }],
    ["with notifications off", { enabled: false }],
    ["before the settings are known", { enabled: undefined }],
    ["once the person answered", { answered: true }],
  ] as const)("does not ask %s", (_case, change) => {
    expect(shouldAskOnFirstOpen({ ...DUE, ...change })).toBe(false);
  });
});

function deviceStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    items,
  };
}

const REFUSING = {
  getItem: () => {
    throw new Error("SecurityError");
  },
  setItem: () => {
    throw new Error("QuotaExceededError");
  },
};

describe("firstOpenAnswer", () => {
  // A new visit keeps the device's storage and nothing else.
  async function nextVisit() {
    vi.resetModules();
    return (await import("./first-open")).firstOpenAnswer;
  }

  it("is not answered on a device that has nothing kept", () => {
    expect(firstOpenAnswer(deviceStorage(), "user_new").answered()).toBe(false);
  });

  it("stays answered on the next visit", async () => {
    const storage = deviceStorage();
    firstOpenAnswer(storage, "user_kept").remember();

    const later = await nextVisit();

    expect(later(storage, "user_kept").answered()).toBe(true);
  });

  it("is kept for each person separately", async () => {
    const storage = deviceStorage();
    firstOpenAnswer(storage, "user_first").remember();

    expect(firstOpenAnswer(storage, "user_second").answered()).toBe(false);

    const later = await nextVisit();
    expect(later(storage, "user_second").answered()).toBe(false);
  });

  it("counts storage that refuses to be read as not answered", () => {
    expect(firstOpenAnswer(REFUSING, "user_blocked").answered()).toBe(false);
  });

  it("holds the answer for this visit when storage refuses it", async () => {
    const answer = firstOpenAnswer(REFUSING, "user_private");

    expect(() => answer.remember()).not.toThrow();
    expect(firstOpenAnswer(REFUSING, "user_private").answered()).toBe(true);

    const later = await nextVisit();
    expect(later(REFUSING, "user_private").answered()).toBe(false);
  });
});

describe("runWhenQuiet", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function page({ busy = false } = {}) {
    let isBusy = busy;
    let onChange: (() => void) | null = null;
    const run = vi.fn();
    const stop = runWhenQuiet({
      isBusy: () => isBusy,
      watch: (listener) => {
        onChange = listener;
        return () => {
          onChange = null;
        };
      },
      run,
      delayMs: 1000,
    });

    return {
      run,
      stop,
      watching: () => onChange !== null,
      change: (next = isBusy) => {
        isBusy = next;
        onChange?.();
      },
    };
  }

  it("runs once the page has been quiet for the whole delay", () => {
    const { run } = page();

    vi.advanceTimersByTime(999);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledOnce();
  });

  it("waits for as long as the page is busy", () => {
    const { run, change } = page({ busy: true });

    vi.advanceTimersByTime(60_000);
    expect(run).not.toHaveBeenCalled();

    change(false);
    vi.advanceTimersByTime(1000);
    expect(run).toHaveBeenCalledOnce();
  });

  it("starts the delay again after the page was busy", () => {
    const { run, change } = page();

    vi.advanceTimersByTime(600);
    change(true);
    change(false);
    vi.advanceTimersByTime(999);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledOnce();
  });

  it("is not put off by changes that leave the page quiet", () => {
    const { run, change } = page();

    for (let elapsed = 0; elapsed < 1000; elapsed += 100) {
      change();
      vi.advanceTimersByTime(100);
    }

    expect(run).toHaveBeenCalledOnce();
  });

  it("stops watching once it has run", () => {
    const { run, watching, change } = page();

    vi.advanceTimersByTime(1000);
    change();
    vi.advanceTimersByTime(1000);

    expect(watching()).toBe(false);
    expect(run).toHaveBeenCalledOnce();
  });

  it("never runs after it is stopped", () => {
    const { run, stop, watching } = page();

    stop();
    vi.advanceTimersByTime(60_000);

    expect(watching()).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });
});
