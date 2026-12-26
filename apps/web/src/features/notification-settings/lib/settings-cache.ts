import {
  pauseEnd,
  type NotificationSettings,
  type PauseNotifications,
  type UpdateNotificationSettings,
} from "@haccp/shared";
import type {
  QueryClient,
  QueryKey,
  UseMutationOptions,
} from "@tanstack/react-query";
import { networkRequestError } from "@/lib/api/api-utils";
import { refreshQuery } from "@/lib/api/refresh-query";
import { canBeRead, forgetFailure, type Readable } from "./save-failure";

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

export function applyPause(timeZone: string) {
  return (
    settings: NotificationSettings,
    choice: PauseNotifications,
  ): NotificationSettings => {
    const { workingHours } = settings;
    const until = pauseEnd(choice, {
      workingHours,
      now: new Date(),
      timeZone,
    });
    // Null for a moment the API will refuse.
    return until ? { ...settings, pausedUntil: until.toISOString() } : settings;
  };
}

export function applyResume(
  settings: NotificationSettings,
): NotificationSettings {
  return { ...settings, pausedUntil: null };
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
    control,
    whenGone,
  }: {
    send: (variables: V) => Promise<NotificationSettings>;
    /** Shown at once; without it the change shows when the API has answered. */
    preview?: (
      settings: NotificationSettings,
      variables: V,
    ) => NotificationSettings;
    /** Whether whoever asked for the change is still the one signed in. */
    isCurrent: () => boolean;
    /** The element of the control that asks, beside which a failure is read. */
    control: () => Readable;
    /** Tells a failure whose control has gone. */
    whenGone: (error: Error) => void;
  },
): UseMutationOptions<NotificationSettings, Error, V, { from: Readable }> {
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
      // Offline, Clerk retries a token for about 15 s, and the change looks saved meanwhile.
      if (navigator.onLine === false) {
        throw networkRequestError(new Error("The device is offline"));
      }
      return send(variables);
    },
    onMutate: async (variables) => {
      const from = control();
      // A fetch in flight could put older settings over the preview.
      await queryClient.cancelQueries({ queryKey, exact: true });
      const shown = queryClient.getQueryData<NotificationSettings>(queryKey);
      if (!shown) {
        return { from };
      }
      // The first change under way finds no preview on screen yet.
      if (!queryClient.getQueryData(saved)) {
        save(shown);
      }
      if (preview) {
        queryClient.setQueryData(queryKey, preview(shown, variables));
      }
      return { from };
    },
    onSuccess: (settings) => {
      forgetFailure(queryClient, queryKey);
      save(settings);
      settle();
    },
    onError: (error, _variables, context) => {
      settle();
      if (isCurrent() && !canBeRead(context?.from ?? null)) {
        whenGone(error);
      }
    },
  };
}

/** A read now would put the old settings over a change on its way. */
export function settingsRefetchOptions(
  queryClient: QueryClient,
  queryKey: QueryKey,
) {
  const unlessChanging =
    <T extends true | "always">(otherwise: T) =>
    () =>
      queryClient.isMutating({ mutationKey: changeKey(queryKey) }) > 0
        ? false
        : otherwise;

  return {
    // Plain `true` would skip a tab shown again within the staleTime.
    refetchOnWindowFocus: unlessChanging("always"),
    refetchOnReconnect: unlessChanging(true),
    refetchOnMount: unlessChanging(true),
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
