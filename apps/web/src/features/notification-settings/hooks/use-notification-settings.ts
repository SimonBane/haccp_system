"use client";

import { useAuth } from "@clerk/nextjs";
import { LIVE_EVENT, notificationSettingsResponseSchema } from "@haccp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import { useLiveEvent } from "@/lib/live/live-provider";
import { forgetOthersFailures } from "../lib/save-failure";
import {
  refreshSettingsOnPing,
  settingsRefetchOptions,
} from "../lib/settings-cache";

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
    ...settingsRefetchOptions(queryClient, queryKey),
  });

  useEffect(() => {
    forgetOthersFailures(
      queryClient,
      queryKeys.notificationSettings(userId ?? ""),
    );
  }, [queryClient, userId]);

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
