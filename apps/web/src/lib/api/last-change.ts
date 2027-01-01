import { currentInstant } from "@haccp/shared";
import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { serverClock } from "@/lib/server-clock";
import { pageLoadedAt, type Read } from "./page-loaded-at";

/** For what the two clocks can't agree on; it costs at most one more reload. */
const CLOCK_SLACK_MS = 60_000;

/** Load times that make a list reload when it is shown. */
const KNOWN_OLD = 0;
const MAYBE_OLD = 1;

type Marks = Map<string, Temporal.Instant>;

/** When each list last changed, and when it last may have. */
const changes = new WeakMap<QueryClient, Marks>();
const possibleChanges = new WeakMap<QueryClient, Marks>();

/** Every list's key starts with its name and the location or company it belongs to. */
const listOf = (queryKey: QueryKey) => JSON.stringify(queryKey.slice(0, 2));

function mark(
  marks: WeakMap<QueryClient, Marks>,
  queryClient: QueryClient,
  lists: QueryKey[],
): void {
  const times: Marks = marks.get(queryClient) ?? new Map();
  for (const list of lists) times.set(listOf(list), currentInstant());
  marks.set(queryClient, times);
}

/** Rows from before this are never shown when a screen opens. */
export function markChanged(
  queryClient: QueryClient,
  ...lists: QueryKey[]
): void {
  mark(changes, queryClient, lists);
}

/** Rows from before this are shown while they reload. */
export function markMaybeChanged(
  queryClient: QueryClient,
  ...lists: QueryKey[]
): void {
  mark(possibleChanges, queryClient, lists);
}

function isReadBefore(
  changedAt: Temporal.Instant | undefined,
  readAt: string,
): boolean {
  if (!changedAt) return false;
  const changedMs = Math.max(
    changedAt.epochMilliseconds,
    serverClock.now(changedAt).epochMilliseconds,
  );
  const readMs = Temporal.Instant.from(readAt).epochMilliseconds;
  return readMs <= changedMs + CLOCK_SLACK_MS;
}

/** When the page was read, or a time that makes it reload when it may be from before a change. */
export function seededAt(
  queryClient: QueryClient,
  list: QueryKey,
  readAt: string,
): number {
  // On the server the clock would be shared between people.
  if (typeof window !== "undefined") serverClock.note(readAt);

  const key = listOf(list);
  if (isReadBefore(changes.get(queryClient)?.get(key), readAt)) {
    return KNOWN_OLD;
  }
  if (isReadBefore(possibleChanges.get(queryClient)?.get(key), readAt)) {
    return MAYBE_OLD;
  }
  return pageLoadedAt(readAt);
}

/** Whether rows are from before a change, and about to reload. `updatedAt` is when they were loaded. */
export function areRowsKnownOld(
  queryClient: QueryClient,
  queryKey: QueryKey,
  updatedAt: number,
): boolean {
  if (updatedAt === KNOWN_OLD) return true;

  const changedAt = changes.get(queryClient)?.get(listOf(queryKey));
  return (
    changedAt !== undefined &&
    updatedAt < changedAt.epochMilliseconds &&
    // Without this nothing reloads them, and they would stay hidden.
    Boolean(queryClient.getQueryState(queryKey)?.isInvalidated)
  );
}

/** Query options that start from the server's read, and count it as old as it is. */
export function seededFrom<T>(
  queryClient: QueryClient,
  list: QueryKey,
  read: Read<T> | undefined,
) {
  return {
    initialData: read?.data,
    initialDataUpdatedAt: () =>
      read ? seededAt(queryClient, list, read.readAt) : undefined,
  };
}
