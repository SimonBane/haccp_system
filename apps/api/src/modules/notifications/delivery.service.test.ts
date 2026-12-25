import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../../core/db/client.js";
import { logger } from "../../lib/logger.js";
import { deliveryService } from "./delivery.service.js";

const sentry = vi.hoisted(() => ({
  captureException: vi.fn(),
  flush: vi.fn<() => Promise<boolean>>(),
}));
const repository = vi.hoisted(() => ({
  takeDue: vi.fn<() => Promise<string[]>>(),
  findForSending: vi.fn(() => Promise.resolve([])),
}));

vi.mock("../../lib/sentry.js", () => ({ isSentryEnabled: () => true }));
vi.mock("@sentry/hono/node", () => sentry);
vi.mock("../../core/push/push-sender.js", () => ({
  isPushConfigured: () => true,
}));
vi.mock("./delivery.repository.js", () => ({ deliveryRepository: repository }));

const db = {} as Db;
const NOW = new Date("2026-12-24T12:00:00Z").getTime();

/** Ids of committed deliveries that nobody has taken. */
let due: string[];

const sendSoon = () => deliveryService.sendSoon(db);
const takings = () => repository.takeDue.mock.calls.length;

beforeEach(() => {
  due = [];
  repository.takeDue.mockReset().mockImplementation(() => {
    // What the query saw, answered a moment later.
    const taken = due.splice(0, 20);
    return Promise.resolve(taken);
  });
  repository.findForSending.mockClear();
  sentry.captureException.mockReset();
  sentry.flush.mockReset().mockResolvedValue(true);
  vi.spyOn(logger, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("sendSoon", () => {
  it("gives every call during a run the same promise, and looks once more for all of them", async () => {
    const runs = Array.from({ length: 75 }, sendSoon);

    expect(new Set(runs).size).toBe(1);
    await runs[0];
    expect(takings()).toBe(2);
  });

  it("starts anew once a run is over", async () => {
    const first = sendSoon();
    await first;

    expect(sendSoon()).not.toBe(first);
    await sendSoon();
  });

  it("serves a call that arrives at any moment of a run's end", async () => {
    let endedBeforeTheCall = 0;

    for (let steps = 0; steps < 40; steps += 1) {
      let ended = false;
      const run = sendSoon().then(() => {
        ended = true;
      });
      // One step at a time through everything between the last look and the end.
      for (let step = 0; step < steps; step += 1) await Promise.resolve();
      if (ended) endedBeforeTheCall += 1;

      due.push(`committed after ${steps} steps`);
      await sendSoon();
      expect(due, `after ${steps} steps`).toEqual([]);
      await run;
    }

    // The steps reached past the end, so no moment was left out.
    expect(endedBeforeTheCall).toBeGreaterThan(0);
    expect(endedBeforeTheCall).toBeLessThan(40);
  });

  it("starts no batch after 40 seconds under steady traffic, whoever calls", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(NOW);
    let second = 0;
    repository.takeDue.mockImplementation(async () => {
      await Promise.resolve();
      second += 1;
      clock.mockReturnValue(NOW + second * 1000);
      void sendSoon();
      // Sometimes nothing is due, and the next look comes from the call above.
      return second % 3 === 0 ? [] : ["one"];
    });

    await sendSoon();
    expect(takings()).toBe(40);

    repository.takeDue.mockReset().mockResolvedValue([]);
    await sendSoon();
    expect(takings()).toBe(1);
  });

  it("reports a failing run once, rejects nobody, and can run again", async () => {
    const failure = new Error("database is down");
    repository.takeDue.mockRejectedValueOnce(failure);

    await Promise.all(Array.from({ length: 5 }, sendSoon));

    expect(logger.error).toHaveBeenCalledExactlyOnceWith(
      { err: failure, task: "send notifications" },
      "Background task failed",
    );
    expect(sentry.captureException).toHaveBeenCalledExactlyOnceWith(failure, {
      tags: { background_task: "send notifications" },
    });

    due.push("later");
    await sendSoon();
    expect(due).toEqual([]);
  });

  it("starts anew while the report of a failed run is still going out", async () => {
    let sent!: () => void;
    sentry.flush.mockReturnValue(
      new Promise((resolve) => (sent = () => resolve(true))),
    );
    repository.takeDue.mockRejectedValueOnce(new Error("database is down"));
    let released = false;
    const failed = sendSoon().then(() => {
      released = true;
    });
    await vi.waitFor(() => expect(sentry.flush).toHaveBeenCalled());

    due.push("later");
    await sendSoon();
    expect(due).toEqual([]);
    // Still holds the instance until Sentry has the report.
    expect(released).toBe(false);

    sent();
    await failed;
  });
});
