"use client";

import { useAuth } from "@clerk/nextjs";
import {
  LIVE_EVENT,
  notificationListResponseSchema,
  type NotificationResponse,
} from "@haccp/shared";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import { backupInterval } from "@/lib/live/backup-interval";
import { useLiveEvent, useLiveStatus } from "@/lib/live/live-provider";
import { notificationList, refreshOnPing } from "../lib/notification-cache";

export function useNotifications() {
  const { userId, orgId } = useAuth();
  const { fetchJson } = useAuthenticatedFetch();
  const queryClient = useQueryClient();
  const liveStatus = useLiveStatus();
  const queryKey = queryKeys.notifications(orgId ?? "", userId ?? "");

  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, signal }) =>
      fetchJson(
        pageParam ? `/notifications?cursor=${pageParam}` : "/notifications",
        notificationListResponseSchema,
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    enabled: Boolean(userId && orgId),
    meta: { quietRefetch: true },
    // Plain `true` would skip a tab shown again within the staleTime.
    refetchOnWindowFocus: "always",
    refetchInterval: backupInterval(liveStatus),
  });

  useLiveEvent(LIVE_EVENT.NOTIFICATIONS, () => {
    void refreshOnPing(queryClient, queryKey);
  });

  // Kept: the toasts' effect runs whenever this list changes.
  const items = useMemo<NotificationResponse[]>(
    () => query.data?.pages.flatMap((page) => page.items) ?? [],
    [query.data],
  );

  return { items, ...notificationList(query) };
}
