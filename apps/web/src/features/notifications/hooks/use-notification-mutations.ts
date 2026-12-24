"use client";

import { useAuth } from "@clerk/nextjs";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import {
  patchReadInCache,
  refreshNotifications,
} from "../lib/notification-cache";

export function useNotificationMutations() {
  const { userId, orgId } = useAuth();
  const { fetchVoid } = useAuthenticatedFetch();
  const queryClient = useQueryClient();
  const queryKey = queryKeys.notifications(orgId ?? "", userId ?? "");

  // Also after a failure, which puts back what the patch claimed.
  function settle() {
    void refreshNotifications(queryClient, queryKey);
  }

  const markRead = useMutation({
    mutationFn: (id: string) =>
      fetchVoid(`/notifications/${id}/read`, { method: "POST" }),
    onMutate: (id) => patchReadInCache(queryClient, queryKey, [id]),
    onSettled: settle,
  });

  const markAllRead = useMutation({
    mutationFn: (upTo: string) =>
      fetchVoid("/notifications/read-all", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ upTo }),
      }),
    onMutate: () => patchReadInCache(queryClient, queryKey, "all"),
    onSettled: settle,
  });

  return { markRead: markRead.mutate, markAllRead: markAllRead.mutate };
}
