"use client";

import {
  checkResponseSchema,
  createCheckSchema,
  updateCheckSchema,
  type CreateCheckInput,
  type UpdateCheckInput,
} from "@haccp/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { checkApiPath } from "@/features/checks/lib/paths";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { markChanged } from "@/lib/api/last-change";
import { queryKeys } from "@/lib/api/query-keys";

export type CheckSave =
  | { locationId: string; checkId: null; input: CreateCheckInput }
  | { locationId: string; checkId: string; input: UpdateCheckInput };

/** Saves a check with its schedules at one location, in one request. */
export function useCheckSave() {
  const { fetchJson } = useAuthenticatedFetch();
  const queryClient = useQueryClient();

  return useMutation({
    meta: { handlesError: true },
    mutationFn: async (save: CheckSave) => {
      const [method, payload] =
        save.checkId === null
          ? ["POST", createCheckSchema.parse(save.input)]
          : ["PUT", updateCheckSchema.parse(save.input)];
      const path = checkApiPath(save.locationId, save.checkId);
      return fetchJson(path, checkResponseSchema, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    },
    onSuccess: async (_saved, save) => {
      if (save.checkId !== null) {
        // A read from before the save would put the old check back.
        await queryClient.cancelQueries({
          queryKey: queryKeys.check(save.locationId, save.checkId),
          exact: true,
        });
      }
      markChanged(
        queryClient,
        queryKeys.checks(save.locationId),
        queryKeys.todayByLocation(save.locationId),
        queryKeys.records(save.locationId),
      );
      // Only the list: the answer is the check itself, and other checks reload when shown.
      void queryClient.invalidateQueries({
        queryKey: queryKeys.checks(save.locationId),
        exact: true,
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.todayByLocation(save.locationId),
      });
    },
  });
}
