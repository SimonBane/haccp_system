import { currentInstant } from "@haccp/shared";

/** A page can be loaded ahead and shown minutes later; a larger step back means the device clock was put right. */
const CLOCK_SET_MS = 10 * 60_000;

/** Tells the server's time on a device whose own clock can be wrong. */
export function createServerClock() {
  let aheadMs: number | null = null;
  let newestReadMs = -Infinity;

  return {
    /** A page is shown some time after it was read, so the largest difference is the closest. */
    note(readAt: string, deviceNow = currentInstant()): void {
      const readMs = Temporal.Instant.from(readAt).epochMilliseconds;
      const ahead = readMs - deviceNow.epochMilliseconds;
      // An open screen notes its own old read every minute, which says nothing about the clock.
      const isNewRead = readMs > newestReadMs;
      newestReadMs = Math.max(newestReadMs, readMs);

      if (
        aheadMs === null ||
        ahead > aheadMs ||
        (isNewRead && aheadMs - ahead > CLOCK_SET_MS)
      ) {
        aheadMs = ahead;
      }
    },
    now(deviceNow = currentInstant()): Temporal.Instant {
      return deviceNow.add({ milliseconds: aheadMs ?? 0 });
    },
  };
}

/** Only noted in the browser: on the server it would be shared between people. */
export const serverClock = createServerClock();
