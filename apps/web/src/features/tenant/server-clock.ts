import { currentInstant } from "@haccp/shared";

/** Tells the server's time on a device whose own clock can be wrong. */
export function createServerClock() {
  let aheadMs: number | null = null;

  return {
    /** A page is shown some time after it was read, so the largest difference is the closest. */
    note(readAt: string, deviceNow = currentInstant()): void {
      const ahead =
        Temporal.Instant.from(readAt).epochMilliseconds -
        deviceNow.epochMilliseconds;
      aheadMs = aheadMs === null ? ahead : Math.max(aheadMs, ahead);
    },
    now(deviceNow = currentInstant()): Temporal.Instant {
      return deviceNow.add({ milliseconds: aheadMs ?? 0 });
    },
  };
}

/** Only noted in the browser: on the server it would be shared between people. */
export const serverClock = createServerClock();
