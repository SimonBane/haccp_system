import { todayChangedSchema } from "@haccp/shared";
import type { Query, QueryClient } from "@tanstack/react-query";
import { markChanged, markMaybeChanged } from "@/lib/api/last-change";
import { queryKeys } from "@/lib/api/query-keys";
import { backupInterval } from "@/lib/live/backup-interval";
import type { LiveStatus } from "@/lib/live/live-connection";
import type { LiveMessage } from "@/lib/live/live-listeners";
import { isSavingToday } from "./today-saves";

/** A reload could bring back the day from before a save; the last save reloads anyway. */
export function todayRefetchOptions(
  queryClient: QueryClient,
  locationId: string,
  status: LiveStatus,
) {
  const unlessSaving =
    <T>(otherwise: T) =>
    () =>
      isSavingToday(queryClient, locationId) ? false : otherwise;

  return {
    // Asked again when a save marks the day, which stops the clock.
    refetchInterval: unlessSaving(backupInterval(status)),
    refetchOnWindowFocus: unlessSaving(true),
    refetchOnReconnect: unlessSaving(true),
  };
}

/** Queries with a message waiting for their running reload to end. */
const waiting = new WeakSet<Query>();

async function reloadQuery(
  queryClient: QueryClient,
  locationId: string,
  query: Query,
): Promise<void> {
  if (waiting.has(query)) return;
  // The last save reloads the location's days and records.
  while (!isSavingToday(queryClient, locationId)) {
    // Not joined: the running one may have read before the change, and its success clears the mark.
    if (!query.promise) {
      return queryClient.invalidateQueries({
        queryKey: query.queryKey,
        exact: true,
      });
    }
    waiting.add(query);
    await query.promise.catch(() => {});
    waiting.delete(query);
  }
}

/** Never rejects. Without a date, every day of the location; Records lists the same checks. */
async function reloadInBackground(
  queryClient: QueryClient,
  { locationId, date }: { locationId: string; date?: string },
): Promise<void> {
  const days = date
    ? queryKeys.today(locationId, date)
    : queryKeys.todayByLocation(locationId);

  await Promise.all(
    [days, queryKeys.records(locationId)]
      .flatMap((queryKey) => queryClient.getQueryCache().findAll({ queryKey }))
      .map((query) => reloadQuery(queryClient, locationId, query)),
  );
}

/** `locationId` is the location on screen; a message for another one only marks its days. */
export function onTodayMessage(
  queryClient: QueryClient,
  locationId: string,
  message: LiveMessage,
): Promise<void> {
  // Screens loaded ahead have no query to reload yet, so their lists are marked.
  if (!message) {
    // Only the connection starting: something may have been missed.
    markMaybeChanged(
      queryClient,
      queryKeys.todayByLocation(locationId),
      queryKeys.records(locationId),
      queryKeys.checks(locationId),
      queryKeys.targets(locationId),
    );
    return reloadInBackground(queryClient, { locationId });
  }
  const change = todayChangedSchema.safeParse(message.payload);
  if (!change.success) return Promise.resolve();

  const { locationId: changedAt, date } = change.data;
  markChanged(
    queryClient,
    queryKeys.todayByLocation(changedAt),
    queryKeys.records(changedAt),
  );
  // Without a date it can be a check or an item that was edited.
  if (!date) {
    markMaybeChanged(
      queryClient,
      queryKeys.checks(changedAt),
      queryKeys.targets(changedAt),
    );
  }
  return reloadInBackground(queryClient, change.data);
}
