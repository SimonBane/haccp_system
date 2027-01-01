"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "@/features/tenant/tenant-provider";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { locationScopedPath } from "@/lib/api/paths";
import { markChanged } from "@/lib/api/last-change";
import { queryKeys } from "@/lib/api/query-keys";

export function useCheckDelete() {
  const { locationId } = useLocation();
  const { fetchVoid } = useAuthenticatedFetch();
  const queryClient = useQueryClient();

  return useMutation({
    meta: { handlesError: true },
    mutationFn: async (checkId: string) => {
      await fetchVoid(
        `${locationScopedPath(locationId, "checks")}/${checkId}`,
        {
          method: "DELETE",
        },
      );
    },
    onSuccess: () => {
      markChanged(
        queryClient,
        queryKeys.checks(locationId),
        queryKeys.todayByLocation(locationId),
        queryKeys.records(locationId),
      );
      void queryClient.invalidateQueries({
        queryKey: queryKeys.checks(locationId),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.todayByLocation(locationId),
      });
    },
  });
}
