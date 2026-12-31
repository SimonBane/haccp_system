import { currentInstant } from "@haccp/shared";
import type { QueryClient } from "@tanstack/react-query";
import { serverClock } from "@/lib/server-clock";
import { pageLoadedAt, type Read } from "./page-loaded-at";

/** For what the two clocks can't agree on; it costs at most one more reload. */
const CLOCK_SLACK_MS = 60_000;

/** When the lists of a location, or of the company, last changed. */
const changes = new WeakMap<QueryClient, Map<string, Temporal.Instant>>();

/** `scope` is a location's id, or the company's for its locations and employees. */
export function markChanged(queryClient: QueryClient, scope: string): void {
  const scopes =
    changes.get(queryClient) ?? new Map<string, Temporal.Instant>();
  scopes.set(scope, currentInstant());
  changes.set(queryClient, scopes);
}

/** When the page was read. 0 when its data may be from before the last change, so that it reloads. */
export function seededAt(
  queryClient: QueryClient,
  scope: string,
  readAt: string,
): number {
  // On the server the clock would be shared between people.
  if (typeof window !== "undefined") serverClock.note(readAt);

  const changedAt = changes.get(queryClient)?.get(scope);
  if (!changedAt) return pageLoadedAt(readAt);

  const changedMs = Math.max(
    changedAt.epochMilliseconds,
    serverClock.now(changedAt).epochMilliseconds,
  );
  const readMs = Temporal.Instant.from(readAt).epochMilliseconds;
  return readMs <= changedMs + CLOCK_SLACK_MS ? 0 : pageLoadedAt(readAt);
}

/** Query options that start from the server's read, and count it as old as it is. */
export function seededFrom<T>(
  queryClient: QueryClient,
  scope: string,
  read: Read<T> | undefined,
) {
  return {
    initialData: read?.data,
    initialDataUpdatedAt: () =>
      read ? seededAt(queryClient, scope, read.readAt) : undefined,
  };
}
