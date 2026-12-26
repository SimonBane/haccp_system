"use client";

import { useAuth } from "@clerk/nextjs";
import {
  notificationSettingsResponseSchema,
  type PauseNotifications,
  type UpdateNotificationSettings,
} from "@haccp/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import { applyUpdate, settingsMutationOptions } from "../lib/settings-cache";

export function useNotificationSettingsMutations() {
  const { userId } = useAuth();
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

  const update = useMutation(
    settingsMutationOptions<UpdateNotificationSettings>(queryClient, queryKey, {
      send: (change) => request("", "PATCH", change),
      preview: applyUpdate,
    }),
  );

  const pause = useMutation(
    settingsMutationOptions<PauseNotifications>(queryClient, queryKey, {
      send: (choice) => request("/pause", "POST", choice),
    }),
  );

  const resume = useMutation(
    settingsMutationOptions<void>(queryClient, queryKey, {
      send: () => request("/pause", "DELETE"),
      preview: (settings) => ({ ...settings, pausedUntil: null }),
    }),
  );

  return { update, pause, resume };
}
