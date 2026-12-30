"use client";

import type { EmployeeResponse } from "@haccp/shared";
import { employeeListResponseSchema } from "@haccp/shared";
import { useQuery } from "@tanstack/react-query";
import { useTenant } from "@/features/tenant/tenant-provider";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { pageLoadedAt } from "@/lib/api/page-loaded-at";
import { queryKeys } from "@/lib/api/query-keys";

type UseEmployeesQueryOptions = {
  initialData?: EmployeeResponse[];
  /** When the server read them, as ISO text. */
  initialReadAt?: string;
};

export function useEmployeesQuery(options?: UseEmployeesQueryOptions) {
  const initialReadAt = options?.initialReadAt;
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
    initialData: options?.initialData,
    initialDataUpdatedAt: () =>
      initialReadAt === undefined ? undefined : pageLoadedAt(initialReadAt),
  });
}
