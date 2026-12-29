import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WEB_API_ERROR_CODE } from "./api-utils";
import { SAVE_TIME_LIMIT_MS, withSaveLimit } from "./save-limit";

const NETWORK_ERROR = { code: WEB_API_ERROR_CODE.NETWORK, kind: "network" };

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("withSaveLimit", () => {
  it("fails at once without a connection, before anything is sent", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    const send = vi.fn(() => Promise.resolve("saved"));

    await expect(withSaveLimit(send)).rejects.toMatchObject(NETWORK_ERROR);

    expect(send).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("gives up after 15 seconds and aborts the request, even while the token is awaited", async () => {
    let signal: AbortSignal | undefined;
    const outcome = vi.fn();
    withSaveLimit((given) => {
      signal = given;
      // The token never comes, so nothing listens to the signal yet.
      return new Promise<never>(() => {});
    }).catch(outcome);

    await vi.advanceTimersByTimeAsync(SAVE_TIME_LIMIT_MS - 1);
    expect(outcome).not.toHaveBeenCalled();
    expect(signal?.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(SAVE_TIME_LIMIT_MS).toBe(15_000);
    expect(outcome).toHaveBeenCalledWith(
      expect.objectContaining(NETWORK_ERROR),
    );
    expect(signal?.aborted).toBe(true);
  });

  it("passes the answer or the error on, and leaves no timer behind", async () => {
    const refused = new Error("refused");

    await expect(withSaveLimit(() => Promise.resolve("saved"))).resolves.toBe(
      "saved",
    );
    expect(vi.getTimerCount()).toBe(0);

    await expect(withSaveLimit(() => Promise.reject(refused))).rejects.toBe(
      refused,
    );
    expect(vi.getTimerCount()).toBe(0);
  });
});
