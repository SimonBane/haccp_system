"use client";

import type { EmployeeResponse } from "@haccp/shared";
import { employeeListResponseSchema } from "@haccp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTenant } from "@/features/tenant/tenant-provider";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { seededFrom } from "@/lib/api/last-change";
import type { Read } from "@/lib/api/page-loaded-at";
import { queryKeys } from "@/lib/api/query-keys";
import { useRowsAreOld } from "@/lib/api/use-rows-are-old";

export function useEmployeesQuery(initial: Read<EmployeeResponse[]>) {
  const { organization } = useTenant();
  const { fetchJson } = useAuthenticatedFetch();
  const queryClient = useQueryClient();

  const queryKey = queryKeys.employees(organization.id);
  const query = useQuery({
    queryKey,
    queryFn: async () => {
      const response = await fetchJson(
        "/employees",
        employeeListResponseSchema,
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
