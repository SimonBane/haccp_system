"use client";

import type { TargetResponse } from "@haccp/shared";
import { targetListResponseSchema } from "@haccp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "@/features/tenant/tenant-provider";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { seededFrom } from "@/lib/api/last-change";
import type { Read } from "@/lib/api/page-loaded-at";
import { queryKeys } from "@/lib/api/query-keys";
import { useRowsAreOld } from "@/lib/api/use-rows-are-old";
import { locationScopedPath } from "@/lib/api/paths";

type UseTargetsQueryOptions = {
  initial: Read<TargetResponse[]>;
  initialLocationId: string;
};

export function useTargetsQuery({
  initial,
  initialLocationId,
}: UseTargetsQueryOptions) {
  const { locationId } = useLocation();
  const { fetchJson } = useAuthenticatedFetch();
  const queryClient = useQueryClient();

  const queryKey = queryKeys.targets(locationId);
  const query = useQuery({
    queryKey,
    queryFn: async () => {
      const response = await fetchJson(
        locationScopedPath(locationId, "targets"),
        targetListResponseSchema,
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
