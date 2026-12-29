import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WEB_API_ERROR_CODE } from "./api-utils";
import { READ_TIME_LIMIT_MS, withReadLimit } from "./read-limit";

describe("withReadLimit", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("aborts and gives up on a read that never answers", async () => {
    let sent: AbortSignal | undefined;
    const read = withReadLimit((signal) => {
      sent = signal;
      return new Promise(() => {});
    }, new AbortController().signal);
    const failure = expect(read).rejects.toMatchObject({
      code: WEB_API_ERROR_CODE.NETWORK,
    });

    await vi.advanceTimersByTimeAsync(READ_TIME_LIMIT_MS - 1);
    expect(sent?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(sent?.aborted).toBe(true);
    await failure;
  });

  it("aborts the read when it is cancelled", () => {
    const cancel = new AbortController();
    let sent: AbortSignal | undefined;
    void withReadLimit((signal) => {
      sent = signal;
      return new Promise(() => {});
    }, cancel.signal);

    cancel.abort();

    expect(sent?.aborted).toBe(true);
  });
});
