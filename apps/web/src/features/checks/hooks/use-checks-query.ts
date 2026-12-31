"use client";

import type { CheckResponse } from "@haccp/shared";
import { checkListResponseSchema } from "@haccp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "@/features/tenant/tenant-provider";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { locationScopedPath } from "@/lib/api/paths";
import { seededFrom } from "@/lib/api/last-change";
import type { Read } from "@/lib/api/page-loaded-at";
import { queryKeys } from "@/lib/api/query-keys";
import { useRowsAreOld } from "@/lib/api/use-rows-are-old";

type UseChecksQueryOptions = {
  initial: Read<CheckResponse[]>;
  initialLocationId: string;
};

export function useChecksQuery({
  initial,
  initialLocationId,
}: UseChecksQueryOptions) {
  const { locationId } = useLocation();
  const { fetchJson } = useAuthenticatedFetch();
  const queryClient = useQueryClient();

  const queryKey = queryKeys.checks(locationId);
  const query = useQuery({
    queryKey,
    queryFn: async () => {
      const response = await fetchJson(
        locationScopedPath(locationId, "checks"),
        checkListResponseSchema,
      );
      return response.items;
    },
    ...seededFrom(
      queryClient,
      queryKey,
      locationId === initialLocationId ? initial : undefined,
    ),
  });
  const areOld = useRowsAreOld(queryKey, {
    updatedAt: query.dataUpdatedAt,
    hasFailed: query.isError || query.isPaused,
  });

  return {
    data: query.data,
    isLoading: query.isLoading || areOld,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
