import { currentInstant } from "@haccp/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAnswerGuard, isStrayClose } from "./popup-guard";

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
    vi.setSystemTime(currentInstant().epochMilliseconds - 3_600_000);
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
