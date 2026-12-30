"use client";

import type { CheckResponse } from "@haccp/shared";
import { checkListResponseSchema } from "@haccp/shared";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "@/features/tenant/tenant-provider";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { locationScopedPath } from "@/lib/api/paths";
import { pageLoadedAt } from "@/lib/api/page-loaded-at";
import { queryKeys } from "@/lib/api/query-keys";

type UseChecksQueryOptions = {
  initialData?: CheckResponse[];
  /** When the server read them, as ISO text. */
  initialReadAt?: string;
  initialLocationId?: string;
};

export function useChecksQuery(options?: UseChecksQueryOptions) {
  const initialReadAt = options?.initialReadAt;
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
    initialDataUpdatedAt: () =>
      initialReadAt === undefined ? undefined : pageLoadedAt(initialReadAt),
  });
}
