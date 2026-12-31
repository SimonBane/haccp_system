"use client";

import type { LocationResponse } from "@haccp/shared";
import { locationListResponseSchema } from "@haccp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTenant } from "@/features/tenant/tenant-provider";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { seededFrom } from "@/lib/api/last-change";
import type { Read } from "@/lib/api/page-loaded-at";
import { queryKeys } from "@/lib/api/query-keys";

export function useLocationsQuery(initial: Read<LocationResponse[]>) {
  const { organization } = useTenant();
  const { fetchJson } = useAuthenticatedFetch();
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: queryKeys.locations(organization.id),
    queryFn: async () => {
      const response = await fetchJson(
        "/locations",
        locationListResponseSchema,
      );
      return response.items;
    },
    ...seededFrom(queryClient, organization.id, initial),
  });
}
