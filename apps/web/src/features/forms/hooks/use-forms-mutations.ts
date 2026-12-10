"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTenant } from "@/features/tenant/tenant-provider";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";

/** Creating and editing a check goes through `useCheckSave`, with its schedules. */
export function useFormsMutations() {
  const { organization } = useTenant();
  const { fetchVoid } = useAuthenticatedFetch();
  const queryClient = useQueryClient();

  const remove = useMutation({
    meta: { handlesError: true },
    mutationFn: async (id: string) => {
      await fetchVoid(`/forms/${id}`, { method: "DELETE" });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.forms(organization.id),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.allTaskTemplates(),
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.allToday() });
    },
  });

  return { remove };
}
