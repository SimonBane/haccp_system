"use client";

import type { TargetResponse } from "@haccp/shared";
import { targetListResponseSchema } from "@haccp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "@/features/tenant/tenant-provider";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { seededFrom } from "@/lib/api/last-change";
import type { Read } from "@/lib/api/page-loaded-at";
import { queryKeys } from "@/lib/api/query-keys";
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

  return useQuery({
    queryKey: queryKeys.targets(locationId),
    queryFn: async () => {
      const response = await fetchJson(
        locationScopedPath(locationId, "targets"),
        targetListResponseSchema,
      );
      return response.items;
    },
    ...seededFrom(
      queryClient,
      locationId,
      locationId === initialLocationId ? initial : undefined,
    ),
  });
}
