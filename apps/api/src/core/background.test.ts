import { DrizzleQueryError } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { logger } from "../lib/logger.js";
import { runInBackground, settleBackground } from "./background.js";

const sentry = vi.hoisted(() => ({
  enabled: false,
  captureException: vi.fn(),
  flush: vi.fn<(timeout?: number) => Promise<boolean>>(),
}));
const waitUntil = vi.hoisted(() =>
  vi.fn<(promise: Promise<unknown>) => void>(),
);

vi.mock("../lib/sentry.js", () => ({
  isSentryEnabled: () => sentry.enabled,
}));
vi.mock("@sentry/hono/node", () => ({
  captureException: sentry.captureException,
  flush: sentry.flush,
}));
vi.mock("@vercel/functions", () => ({ waitUntil }));

const logError = vi.spyOn(logger, "error").mockImplementation(() => {});

beforeEach(() => {
  sentry.enabled = false;
  sentry.captureException.mockClear();
  sentry.flush.mockReset().mockResolvedValue(true);
  waitUntil.mockClear();
  logError.mockClear();
});

/** A promise the test resolves by hand, to hold a task where it is. */
function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

describe("runInBackground", () => {
  it("reports a failing task and doesn't throw", async () => {
    sentry.enabled = true;
    const failure = new Error("push service is down");

    expect(() =>
      runInBackground("send-pushes", () => Promise.reject(failure)),
    ).not.toThrow();
    await settleBackground();

    expect(logError).toHaveBeenCalledWith(
      { err: failure, task: "send-pushes" },
      "Background task failed",
    );
    expect(sentry.captureException).toHaveBeenCalledWith(failure, {
      tags: { background_task: "send-pushes" },
    });
  });

  it("keeps the values of a failed query out of Sentry", async () => {
    sentry.enabled = true;
    const failure = new DrizzleQueryError("select $1", ["Ivan's phone"]);

    runInBackground("send-pushes", () => Promise.reject(failure));
    await settleBackground();

    const [reported] = sentry.captureException.mock.calls[0] as [Error];
    expect(reported.message).toBe("Failed query: select $1");
    expect(reported.stack).not.toContain("Ivan's phone");
  });

  it("catches a task that throws before it returns a promise", async () => {
    const failure = new Error("broke at once");

    expect(() =>
      runInBackground("send-pushes", () => {
        throw failure;
      }),
    ).not.toThrow();
    await settleBackground();

    expect(logError).toHaveBeenCalledWith(
      { err: failure, task: "send-pushes" },
      "Background task failed",
    );
  });

  it("sends nothing to Sentry when it is off", async () => {
    runInBackground("send-pushes", () => Promise.reject(new Error("down")));
    await settleBackground();

    expect(logError).toHaveBeenCalledOnce();
    expect(sentry.captureException).not.toHaveBeenCalled();
    expect(sentry.flush).not.toHaveBeenCalled();
  });

  it("keeps the instance alive until the task and its report are done", async () => {
    sentry.enabled = true;
    const work = gate();
    const sent = gate();
    sentry.flush.mockImplementation(async () => {
      await sent.opened;
      return true;
    });
    let released = false;

    runInBackground("send-pushes", async () => {
      await work.opened;
      throw new Error("down");
    });
    expect(waitUntil).toHaveBeenCalledOnce();
    const held = waitUntil.mock.calls[0][0].then(() => {
      released = true;
    });

    work.open();
    await vi.waitFor(() => expect(sentry.flush).toHaveBeenCalledWith(2000));
    expect(released).toBe(false);

    sent.open();
    await held;
    expect(released).toBe(true);
  });
});

describe("settleBackground", () => {
  it("settles only when tasks started by other tasks are done too", async () => {
    const outer = gate();
    const inner = gate();
    let innerDone = false;
    let settled = false;

    runInBackground("outer", async () => {
      await outer.opened;
      runInBackground("inner", async () => {
        await inner.opened;
        innerDone = true;
      });
    });
    const settling = settleBackground().then(() => {
      settled = true;
    });

    outer.open();
    // A macrotask, so every pending continuation has had its turn.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(false);

    inner.open();
    await settling;
    expect(innerDone).toBe(true);
  });
});
