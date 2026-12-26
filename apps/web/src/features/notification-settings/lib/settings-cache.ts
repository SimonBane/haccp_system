import type {
  NotificationSettings,
  UpdateNotificationSettings,
} from "@haccp/shared";
import type {
  QueryClient,
  QueryKey,
  UseMutationOptions,
} from "@tanstack/react-query";
import { refreshQuery } from "@/lib/api/refresh-query";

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

/** What the API last said, kept while changes are under way. */
const savedKey = (queryKey: QueryKey) => [...queryKey, "saved"];

export function settingsMutationOptions<V>(
  queryClient: QueryClient,
  queryKey: QueryKey,
  {
    send,
    preview,
    isCurrent,
  }: {
    send: (variables: V) => Promise<NotificationSettings>;
    /** Shown at once; without it the change shows when the API has answered. */
    preview?: (
      settings: NotificationSettings,
      variables: V,
    ) => NotificationSettings;
    /** Whether whoever asked for the change is still the one signed in. */
    isCurrent: () => boolean;
  },
): UseMutationOptions<NotificationSettings, Error, V> {
  const mutationKey = changeKey(queryKey);
  const saved = savedKey(queryKey);

  const save = (settings: NotificationSettings) => {
    // A hung request can outlast the default gc time.
    queryClient.setQueryDefaults(saved, { gcTime: Infinity });
    queryClient.setQueryData(saved, settings);
  };

  const settle = () => {
    // A change still counts itself while its callbacks run.
    if (queryClient.isMutating({ mutationKey }) > 1) {
      return;
    }
    queryClient.setQueryData(queryKey, queryClient.getQueryData(saved));
    queryClient.removeQueries({ queryKey: saved, exact: true });
    // For what another change or a skipped ping left unknown.
    void refreshQuery(queryClient, queryKey);
  };

  return {
    mutationKey,
    // One at a time, so the server ends on the last change.
    scope: { id: JSON.stringify(mutationKey) },
    // Paused while offline, a change would look saved.
    networkMode: "always",
    meta: { handlesError: true },
    mutationFn: async (variables) => {
      // The request takes the token of whoever is signed in when it starts.
      if (!isCurrent()) {
        throw new Error("The person who asked for the change has signed out");
      }
      return send(variables);
    },
    onMutate: async (variables) => {
      // A fetch in flight could put older settings over the preview.
      await queryClient.cancelQueries({ queryKey, exact: true });
      const shown = queryClient.getQueryData<NotificationSettings>(queryKey);
      if (!shown) {
        return;
      }
      // The first change under way finds no preview on screen yet.
      if (!queryClient.getQueryData(saved)) {
        save(shown);
      }
      if (preview) {
        queryClient.setQueryData(queryKey, preview(shown, variables));
      }
    },
    onSuccess: (settings) => {
      save(settings);
      settle();
    },
    onError: settle,
  };
}

export async function refreshSettingsOnPing(
  queryClient: QueryClient,
  queryKey: QueryKey,
): Promise<void> {
  // The last change under way refreshes when it settles.
  if (queryClient.isMutating({ mutationKey: changeKey(queryKey) }) === 0) {
    await refreshQuery(queryClient, queryKey);
  }
}
