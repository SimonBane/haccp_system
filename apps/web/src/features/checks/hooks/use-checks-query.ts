"use client";

import type { CheckResponse } from "@haccp/shared";
import { checkListResponseSchema } from "@haccp/shared";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "@/features/tenant/tenant-provider";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { locationScopedPath } from "@/lib/api/paths";
import { queryKeys } from "@/lib/api/query-keys";

type UseChecksQueryOptions = {
  initialData?: CheckResponse[];
  initialLocationId?: string;
};

export function useChecksQuery(options?: UseChecksQueryOptions) {
  const { locationId } = useLocation();
  const { fetchJson } = useAuthenticatedFetch();

  const initialData =
    options?.initialData && locationId === options.initialLocationId
      ? options.initialData
      : undefined;

  return useQuery({
    queryKey: queryKeys.checks(locationId),
    queryFn: async () => {
      const response = await fetchJson(
        locationScopedPath(locationId, "checks"),
        checkListResponseSchema,
      );
      return response.items;
    },
    initialData,
  });
}
