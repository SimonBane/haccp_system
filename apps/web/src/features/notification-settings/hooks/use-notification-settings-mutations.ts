"use client";

import { useAuth, useClerk } from "@clerk/nextjs";
import {
  notificationSettingsResponseSchema,
  type PauseNotifications,
  type UpdateNotificationSettings,
} from "@haccp/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import { applyUpdate, settingsMutationOptions } from "../lib/settings-cache";

/** Each control calls this itself, so its error follows its own latest change. */
export function useNotificationSettingsMutations() {
  const { userId } = useAuth();
  const clerk = useClerk();
  const { fetchJson } = useAuthenticatedFetch();
  const queryClient = useQueryClient();
  const queryKey = queryKeys.notificationSettings(userId ?? "");

  const request = (path: string, method: string, body?: object) =>
    fetchJson(
      `/notification-settings${path}`,
      notificationSettingsResponseSchema,
      {
        method,
        ...(body && {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
      },
    );

  // Asked of Clerk when sending: the component may be gone by then, its userId stale.
  const isCurrent = () => clerk.user?.id === userId;

  const update = useMutation(
    settingsMutationOptions<UpdateNotificationSettings>(queryClient, queryKey, {
      send: (change) => request("", "PATCH", change),
      preview: applyUpdate,
      isCurrent,
    }),
  );

  const pause = useMutation(
    settingsMutationOptions<PauseNotifications>(queryClient, queryKey, {
      send: (choice) => request("/pause", "POST", choice),
      isCurrent,
    }),
  );

  const resume = useMutation(
    settingsMutationOptions<void>(queryClient, queryKey, {
      send: () => request("/pause", "DELETE"),
      preview: (settings) => ({ ...settings, pausedUntil: null }),
      isCurrent,
    }),
  );

  return { update, pause, resume };
}
