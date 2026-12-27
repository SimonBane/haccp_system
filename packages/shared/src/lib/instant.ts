/** To the millisecond, as moments are sent and read: finer digits would make equal moments differ. */
export function currentInstant(): Temporal.Instant {
  return toMilliseconds(Temporal.Now.instant());
}

export function toMilliseconds(instant: Temporal.Instant): Temporal.Instant {
  return Temporal.Instant.fromEpochMilliseconds(instant.epochMilliseconds);
}

/** The text every response uses: always UTC with three decimals, unlike `toString()`. */
export function instantToIso(instant: Temporal.Instant): string {
  return instant.toString({ fractionalSecondDigits: 3 });
}

export function isBefore(a: Temporal.Instant, b: Temporal.Instant): boolean {
  return Temporal.Instant.compare(a, b) < 0;
}

export function isAfter(a: Temporal.Instant, b: Temporal.Instant): boolean {
  return Temporal.Instant.compare(a, b) > 0;
}
