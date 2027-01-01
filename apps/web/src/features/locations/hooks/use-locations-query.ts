"use client";

import type { LocationResponse } from "@haccp/shared";
import { locationListResponseSchema } from "@haccp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTenant } from "@/features/tenant/tenant-provider";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { seededFrom } from "@/lib/api/last-change";
import type { Read } from "@/lib/api/page-loaded-at";
import { queryKeys } from "@/lib/api/query-keys";
import { useRowsAreOld } from "@/lib/api/use-rows-are-old";

export function useLocationsQuery(initial: Read<LocationResponse[]>) {
  const { organization } = useTenant();
  const { fetchJson } = useAuthenticatedFetch();
  const queryClient = useQueryClient();

  const queryKey = queryKeys.locations(organization.id);
  const query = useQuery({
    queryKey,
    queryFn: async () => {
      const response = await fetchJson(
        "/locations",
        locationListResponseSchema,
      );
      return response.items;
    },
    ...seededFrom(queryClient, queryKey, initial),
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
