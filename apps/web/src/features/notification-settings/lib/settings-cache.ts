import type {
  NotificationSettings,
  UpdateNotificationSettings,
} from "@haccp/shared";
import type {
  QueryClient,
  QueryKey,
  UseMutationOptions,
} from "@tanstack/react-query";
import { refreshNotifications as refetchNow } from "@/features/notifications/lib/notification-cache";

export function applyUpdate(
  settings: NotificationSettings,
  { enabled, workingHours }: UpdateNotificationSettings,
): NotificationSettings {
  return {
    ...settings,
    // Off and on both end the pause, as in the API.
    ...(enabled !== undefined && { enabled, pausedUntil: null }),
    ...(workingHours !== undefined && { workingHours }),
  };
}

const changeKey = (queryKey: QueryKey) => [...queryKey, "change"];

export function settingsMutationOptions<V>(
  queryClient: QueryClient,
  queryKey: QueryKey,
  {
    send,
    preview,
  }: {
    send: (variables: V) => Promise<NotificationSettings>;
    /** Shown at once; without it the change shows when the API has answered. */
    preview?: (
      settings: NotificationSettings,
      variables: V,
    ) => NotificationSettings;
  },
): UseMutationOptions<
  NotificationSettings,
  Error,
  V,
  NotificationSettings | undefined
> {
  const mutationKey = changeKey(queryKey);
  // A change still counts itself while its callbacks run.
  const isLast = () => queryClient.isMutating({ mutationKey }) === 1;
  // A fetch in flight could put older settings over what is written next.
  const cancelFetch = () =>
    queryClient.cancelQueries({ queryKey, exact: true });

  return {
    mutationKey,
    // One at a time, so the server ends on the last change.
    scope: { id: JSON.stringify(mutationKey) },
    meta: { handlesError: true },
    mutationFn: send,
    onMutate: async (variables) => {
      await cancelFetch();
      const before = queryClient.getQueryData<NotificationSettings>(queryKey);
      if (before && preview) {
        queryClient.setQueryData(queryKey, preview(before, variables));
      }
      return before;
    },
    onSuccess: async (settings) => {
      await cancelFetch();
      if (isLast()) {
        queryClient.setQueryData(queryKey, settings);
      }
    },
    onError: async (_error, _variables, before) => {
      await cancelFetch();
      if (isLast()) {
        queryClient.setQueryData(queryKey, before);
        // `before` may hold an earlier change that failed too.
        void refetchNow(queryClient, queryKey);
      }
    },
  };
}

export async function refreshSettingsOnPing(
  queryClient: QueryClient,
  queryKey: QueryKey,
): Promise<void> {
  // A change under way ends with its own answer; a fetch now could show the old settings.
  if (queryClient.isMutating({ mutationKey: changeKey(queryKey) }) === 0) {
    await refetchNow(queryClient, queryKey);
  }
}
