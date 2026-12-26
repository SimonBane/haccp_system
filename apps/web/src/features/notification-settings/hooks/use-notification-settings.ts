"use client";

import { useAuth } from "@clerk/nextjs";
import { LIVE_EVENT, notificationSettingsResponseSchema } from "@haccp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import { useLiveEvent } from "@/lib/live/live-provider";
import { refreshSettingsOnPing } from "../lib/settings-cache";

export function useNotificationSettings() {
  const { userId, orgId } = useAuth();
  const { fetchJson } = useAuthenticatedFetch();
  const queryClient = useQueryClient();
  const queryKey = queryKeys.notificationSettings(userId ?? "");

  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      fetchJson("/notification-settings", notificationSettingsResponseSchema, {
        signal,
      }),
    // The same in every organization, but the API answers only inside one.
    enabled: Boolean(userId && orgId),
    meta: { quietRefetch: true },
    // Plain `true` would skip a tab shown again within the staleTime.
    refetchOnWindowFocus: "always",
  });

  useLiveEvent(LIVE_EVENT.NOTIFICATION_SETTINGS, () => {
    void refreshSettingsOnPing(queryClient, queryKey);
  });

  return {
    settings: query.data,
    // A failed refresh leaves the loaded settings in use.
    isError: query.isError && !query.data,
    error: query.error,
    retry: () => void query.refetch(),
  };
}
