import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_TOKEN_TIMEOUT_MS, sessionToken } from "./session-token";

describe("sessionToken", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives up when Clerk's script never loads", async () => {
    const token = sessionToken(() => new Promise(() => {}));
    const failure = expect(token).rejects.toThrow("Clerk did not load in time");

    await vi.advanceTimersByTimeAsync(SESSION_TOKEN_TIMEOUT_MS);

    await failure;
  });

  it("waits for a script that is only slow", async () => {
    const token = sessionToken(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve("token"), SESSION_TOKEN_TIMEOUT_MS - 1);
        }),
    );

    await vi.advanceTimersByTimeAsync(SESSION_TOKEN_TIMEOUT_MS - 1);

    await expect(token).resolves.toBe("token");
  });

  it("leaves no timer behind", async () => {
    await sessionToken(() => Promise.resolve(null));

    expect(vi.getTimerCount()).toBe(0);
  });
});
