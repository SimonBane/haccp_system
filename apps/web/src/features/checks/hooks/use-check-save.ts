"use client";

import {
  checkResponseSchema,
  createCheckSchema,
  updateCheckSchema,
  type CreateCheckInput,
  type UpdateCheckInput,
} from "@haccp/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTenant } from "@/features/tenant/tenant-provider";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { locationScopedPath } from "@/lib/api/paths";
import { queryKeys } from "@/lib/api/query-keys";

export type CheckSave =
  | { locationId: string; formId: null; input: CreateCheckInput }
  | { locationId: string; formId: string; input: UpdateCheckInput };

/** Saves a check with its schedules at one location, in one request. */
export function useCheckSave() {
  const { organization } = useTenant();
  const { fetchJson } = useAuthenticatedFetch();
  const queryClient = useQueryClient();

  return useMutation({
    meta: { handlesError: true },
    mutationFn: async (save: CheckSave) => {
      const checksPath = locationScopedPath(save.locationId, "checks");
      const [path, method, payload] =
        save.formId === null
          ? [checksPath, "POST", createCheckSchema.parse(save.input)]
          : [
              `${checksPath}/${save.formId}`,
              "PUT",
              updateCheckSchema.parse(save.input),
            ];
      return fetchJson(path, checkResponseSchema, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.forms(organization.id),
      });
      // A new version or name reshapes schedules and Today at every location.
      void queryClient.invalidateQueries({
        queryKey: queryKeys.allTaskTemplates(),
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.allToday() });
    },
  });
}
