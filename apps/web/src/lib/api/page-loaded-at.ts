import { currentInstant } from "@haccp/shared";

/** The Back button can bring back a page from minutes ago, whose data then has to reload. */
export function pageLoadedAt(pageTime: string): number {
  // A device clock that is behind would keep the data fresh until it catches up.
  return Math.min(
    Temporal.Instant.from(pageTime).epochMilliseconds,
    currentInstant().epochMilliseconds,
  );
}
