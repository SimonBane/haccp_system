import { todayChangedSchema } from "@haccp/shared";
import type { Query, QueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/api/query-keys";
import { backupInterval } from "@/lib/live/backup-interval";
import type { LiveStatus } from "@/lib/live/live-connection";
import type { LiveMessage } from "@/lib/live/live-listeners";
import { isSavingToday } from "./today-saves";

/** A function for `refetchInterval`: asked again when a save marks the day, which stops the clock. */
export function todayBackupInterval(
  queryClient: QueryClient,
  locationId: string,
  status: LiveStatus,
): number | false {
  return isSavingToday(queryClient, locationId)
    ? false
    : backupInterval(status);
}

/** Days with a message waiting for their running reload to end. */
const waiting = new WeakSet<Query>();

async function reloadDay(
  queryClient: QueryClient,
  locationId: string,
  query: Query,
): Promise<void> {
  if (waiting.has(query)) return;
  // The last save reloads every day of the location.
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

/** Never rejects. Without a date, every day of the location. */
export async function reloadInBackground(
  queryClient: QueryClient,
  { locationId, date }: { locationId: string; date?: string },
): Promise<void> {
  const queryKey = date
    ? queryKeys.today(locationId, date)
    : queryKeys.todayByLocation(locationId);

  await Promise.all(
    queryClient
      .getQueryCache()
      .findAll({ queryKey })
      .map((query) => reloadDay(queryClient, locationId, query)),
  );
}

/** `locationId` is the location on screen; a message for another one only marks its days. */
export function onTodayMessage(
  queryClient: QueryClient,
  locationId: string,
  message: LiveMessage,
): Promise<void> {
  if (!message) return reloadInBackground(queryClient, { locationId });
  const change = todayChangedSchema.safeParse(message.payload);
  return change.success
    ? reloadInBackground(queryClient, change.data)
    : Promise.resolve();
}
