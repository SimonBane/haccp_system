import postgres from "postgres";
import { expect, it, vi } from "vitest";
import { waitForOtherRuns } from "./harness/run-lock.js";

it("makes a second run wait until the first one's connection ends", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const first = postgres(process.env.DATABASE_URL!, { max: 1 });
  const second = postgres(process.env.DATABASE_URL!, { max: 1 });

  try {
    await waitForOtherRuns(first);
    expect(log).not.toHaveBeenCalled();

    let started = false;
    const waiting = waitForOtherRuns(second).then(() => {
      started = true;
    });
    await vi.waitFor(() => expect(log).toHaveBeenCalledOnce());
    await new Promise((done) => setTimeout(done, 200));
    expect(started).toBe(false);

    await first.end({ timeout: 5 });
    await waiting;
    expect(started).toBe(true);
  } finally {
    log.mockRestore();
    await first.end({ timeout: 5 });
    await second.end({ timeout: 5 });
  }
});
