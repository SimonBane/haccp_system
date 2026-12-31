"use client";

import type { CheckResponse } from "@haccp/shared";
import { checkListResponseSchema } from "@haccp/shared";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "@/features/tenant/tenant-provider";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { locationScopedPath } from "@/lib/api/paths";
import { seededFrom, type Read } from "@/lib/api/page-loaded-at";
import { queryKeys } from "@/lib/api/query-keys";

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

  return useQuery({
    queryKey: queryKeys.checks(locationId),
    queryFn: async () => {
      const response = await fetchJson(
        locationScopedPath(locationId, "checks"),
        checkListResponseSchema,
      );
      return response.items;
    },
    ...seededFrom(locationId === initialLocationId ? initial : undefined),
  });
}
