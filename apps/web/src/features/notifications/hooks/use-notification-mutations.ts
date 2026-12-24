"use client";

import { useAuth } from "@clerk/nextjs";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import { markReadOptions } from "../lib/notification-cache";

export function useNotificationMutations() {
  const { userId, orgId } = useAuth();
  const { fetchVoid } = useAuthenticatedFetch();
  const queryClient = useQueryClient();
  const queryKey = queryKeys.notifications(orgId ?? "", userId ?? "");

  const markRead = useMutation(
    markReadOptions<string>(queryClient, queryKey, {
      send: (id) => fetchVoid(`/notifications/${id}/read`, { method: "POST" }),
      ids: (id) => [id],
    }),
  );

  const markAllRead = useMutation(
    markReadOptions<string>(queryClient, queryKey, {
      send: (upTo) =>
        fetchVoid("/notifications/read-all", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ upTo }),
        }),
      ids: () => "all",
    }),
  );

  return { markRead: markRead.mutate, markAllRead: markAllRead.mutate };
}
