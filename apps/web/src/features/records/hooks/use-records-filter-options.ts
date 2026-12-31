"use client";

import { recordsFilterOptionsResponseSchema } from "@haccp/shared";
import { useQuery } from "@tanstack/react-query";
import { useRecordsReloads } from "@/features/records/hooks/use-records-reloads";
import { useLocation } from "@/features/tenant/tenant-provider";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { locationScopedPath } from "@/lib/api/paths";
import { queryKeys } from "@/lib/api/query-keys";
import { withReadLimit } from "@/lib/api/read-limit";

/** The checks, items and people the Records filters offer; the grid works without them. */
export function useRecordsFilterOptions() {
  const { locationId } = useLocation();
  const { fetchJson } = useAuthenticatedFetch();
  const reloads = useRecordsReloads();

  return useQuery({
    queryKey: queryKeys.recordsFilterOptions(locationId),
    queryFn: () =>
      withReadLimit((signal) =>
        fetchJson(
          `${locationScopedPath(locationId, "records")}/filters`,
          recordsFilterOptionsResponseSchema,
          { signal },
        ),
      ),
    ...reloads,
  });
}
