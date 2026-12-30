"use client";

import type { EmployeeResponse } from "@haccp/shared";
import { employeeListResponseSchema } from "@haccp/shared";
import { useQuery } from "@tanstack/react-query";
import { useTenant } from "@/features/tenant/tenant-provider";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { seededFrom, type Read } from "@/lib/api/page-loaded-at";
import { queryKeys } from "@/lib/api/query-keys";

export function useEmployeesQuery(initial: Read<EmployeeResponse[]>) {
  const { organization } = useTenant();
  const { fetchJson } = useAuthenticatedFetch();

  return useQuery({
    queryKey: queryKeys.employees(organization.id),
    queryFn: async () => {
      const response = await fetchJson(
        "/employees",
        employeeListResponseSchema,
      );
      return response.items;
    },
    ...seededFrom(initial),
  });
}
