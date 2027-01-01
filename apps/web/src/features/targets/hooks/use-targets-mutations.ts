"use client";

import {
  targetDuplicateInputSchema,
  targetInputSchema,
  targetResponseSchema,
  type TargetDuplicateInput,
  type TargetInput,
} from "@haccp/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "@/features/tenant/tenant-provider";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { markChanged } from "@/lib/api/last-change";
import { locationScopedPath } from "@/lib/api/paths";
import { queryKeys } from "@/lib/api/query-keys";

export function useTargetsMutations() {
  const { locationId } = useLocation();
  const { fetchJson, fetchVoid } = useAuthenticatedFetch();
  const queryClient = useQueryClient();
  const targetsPath = locationScopedPath(locationId, "targets");

  const invalidateTargets = () => {
    markChanged(
      queryClient,
      queryKeys.targets(locationId),
      queryKeys.checks(locationId),
      queryKeys.todayByLocation(locationId),
      queryKeys.records(locationId),
    );
    void queryClient.invalidateQueries({
      queryKey: queryKeys.targets(locationId),
    });
    // Schedules list their targets by name, and Today copies the name onto each check.
    void queryClient.invalidateQueries({
      queryKey: queryKeys.checks(locationId),
    });
    void queryClient.invalidateQueries({
      queryKey: queryKeys.todayByLocation(locationId),
    });
  };

  const create = useMutation({
    meta: { handlesError: true },
    mutationFn: async (input: TargetInput) => {
      const payload = targetInputSchema.parse(input);
      return fetchJson(targetsPath, targetResponseSchema, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    },
    onSuccess: invalidateTargets,
  });

  const duplicate = useMutation({
    meta: { handlesError: true },
    mutationFn: async ({
      sourceId,
      input,
    }: {
      sourceId: string;
      input: TargetDuplicateInput;
    }) => {
      const payload = targetDuplicateInputSchema.parse(input);
      return fetchJson(
        `${targetsPath}/${sourceId}/duplicate`,
        targetResponseSchema,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
    },
    onSuccess: invalidateTargets,
  });

  const update = useMutation({
    meta: { handlesError: true },
    mutationFn: async ({ id, input }: { id: string; input: TargetInput }) => {
      const payload = targetInputSchema.parse(input);
      return fetchJson(`${targetsPath}/${id}`, targetResponseSchema, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    },
    onSuccess: invalidateTargets,
  });

  const remove = useMutation({
    meta: { handlesError: true },
    mutationFn: async (id: string) => {
      await fetchVoid(`${targetsPath}/${id}`, { method: "DELETE" });
    },
    onSuccess: invalidateTargets,
  });

  return { create, duplicate, update, remove };
}
