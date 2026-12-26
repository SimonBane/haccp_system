import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createAnswerGuard,
  firstOpenAnswer,
  isPageBusy,
  isStrayClose,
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

/** Stands for the page: it knows only which of the asked selectors each element matches. */
function pageWith(...elements: { matching: string; hidden?: boolean }[]) {
  return {
    querySelectorAll: (selectors: string) =>
      elements
        .filter(({ matching }) => selectors.split(", ").includes(matching))
        .map(({ hidden }) => ({
          getClientRects: () => ({ length: hidden ? 0 : 1 }),
        })),
  };
}

const FREE = {
  isFetching: false,
  root: pageWith(),
  focused: { tagName: "BODY", isContentEditable: false },
};

const SKELETON = '[data-slot="skeleton"]';

describe("isPageBusy", () => {
  it.each([
    ["nothing is going on", {}],
    ["nothing has focus", { focused: null }],
    ["a button has focus", { focused: { tagName: "BUTTON" } }],
    [
      "a skeleton is in the page but not shown",
      { root: pageWith({ matching: SKELETON, hidden: true }) },
    ],
  ])("is free when %s", (_case, change) => {
    expect(isPageBusy({ ...FREE, ...change })).toBe(false);
  });

  it.each([
    ["something is being fetched", { isFetching: true }],
    ["a skeleton is shown", { root: pageWith({ matching: SKELETON }) }],
    [
      "one skeleton of several is shown",
      {
        root: pageWith(
          { matching: SKELETON, hidden: true },
          { matching: SKELETON },
        ),
      },
    ],
    ["an input has focus", { focused: { tagName: "INPUT" } }],
    ["a text area has focus", { focused: { tagName: "TEXTAREA" } }],
    ["a select has focus", { focused: { tagName: "SELECT" } }],
    [
      "editable content has focus",
      { focused: { tagName: "DIV", isContentEditable: true } },
    ],
    ["a dialog is open", { root: pageWith({ matching: '[role="dialog"]' }) }],
    [
      "an alert is open",
      { root: pageWith({ matching: '[role="alertdialog"]' }) },
    ],
    ["a menu is open", { root: pageWith({ matching: '[role="menu"]' }) }],
    ["a list is open", { root: pageWith({ matching: '[role="listbox"]' }) }],
  ])("is busy when %s", (_case, change) => {
    expect(isPageBusy({ ...FREE, ...change })).toBe(true);
  });
});

describe("createAnswerGuard", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("takes no answer before the popup has arrived", () => {
    const guard = createAnswerGuard(400);

    vi.advanceTimersByTime(60_000);

    expect(guard.accepts()).toBe(false);
  });

  it("takes an answer once the margin after arriving has passed", () => {
    const guard = createAnswerGuard(400);

    guard.arrived();
    vi.advanceTimersByTime(399);
    expect(guard.accepts()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(guard.accepts()).toBe(true);
  });

  it("is not stopped by a clock set back", () => {
    const guard = createAnswerGuard(400);

    guard.arrived();
    vi.setSystemTime(Date.now() - 3_600_000);
    vi.advanceTimersByTime(400);

    expect(guard.accepts()).toBe(true);
  });
});

describe("isStrayClose", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const justOpened = () => {
    const guard = createAnswerGuard(500);
    guard.arrived();
    return guard;
  };

  it("takes a press outside a popup that has just opened as stray", () => {
    expect(isStrayClose("outside-press", justOpened())).toBe(true);
  });

  it.each(["close-press", "escape-key", undefined])(
    "lets the person close it at once by %s",
    (reason) => {
      expect(isStrayClose(reason, justOpened())).toBe(false);
    },
  );

  it("lets a later press outside close it", () => {
    const guard = justOpened();

    vi.advanceTimersByTime(500);

    expect(isStrayClose("outside-press", guard)).toBe(false);
  });
});
