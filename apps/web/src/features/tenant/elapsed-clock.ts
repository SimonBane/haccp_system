/** The server's time plus what passed since, so a wrong device clock can't move the day. */
export function elapsedClock(
  readAt: string,
  openedAt: Temporal.Instant,
  deviceNow: Temporal.Instant,
): Temporal.Instant {
  const passed = Math.max(
    0,
    deviceNow.epochMilliseconds - openedAt.epochMilliseconds,
  );

  return Temporal.Instant.from(readAt).add({ milliseconds: passed });
}
