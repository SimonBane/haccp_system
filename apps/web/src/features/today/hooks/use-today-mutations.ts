"use client";

import type { OnDemandRecordInput } from "@haccp/shared";
import {
  onDemandRecordInputSchema,
  checkRecordInputSchema,
  checkRecordResponseSchema,
} from "@haccp/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "@/features/tenant/tenant-provider";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { locationScopedPath } from "@/lib/api/paths";
import { applyOptimisticRecord, applyOptimisticVoid } from "../lib/optimistic";
import type { RecordMutationInput } from "../lib/optimistic";
import { reloadToday, todaySaveOptions } from "../lib/today-saves";

type CreateRecordInput = RecordMutationInput & {
  occurrenceId: string;
  date: string;
};
type UpdateRecordInput = RecordMutationInput & {
  recordId: string;
  date: string;
};
type VoidRecordInput = { key: string; recordId: string; date: string };
type CreateEntryInput = OnDemandRecordInput & {
  key: null;
  date: string;
  checkId: string;
};

const JSON_HEADERS = { "Content-Type": "application/json" };

export function useTodayMutations(currentUserId: string) {
  const { locationId } = useLocation();
  const { fetchJson } = useAuthenticatedFetch();
  const queryClient = useQueryClient();

  const createRecord = useMutation(
    todaySaveOptions<CreateRecordInput>(queryClient, locationId, {
      // Extra keys (key, occurrenceId, date) are stripped by the plain (non-strict) object schema.
      send: async (input, signal) =>
        fetchJson(
          locationScopedPath(
            locationId,
            "today/occurrences",
            `/${input.occurrenceId}/record`,
          ),
          checkRecordResponseSchema,
          {
            method: "POST",
            headers: JSON_HEADERS,
            body: JSON.stringify(checkRecordInputSchema.parse(input)),
            signal,
          },
        ),
      patch: (day, input) => applyOptimisticRecord(day, input, currentUserId),
    }),
  );

  const updateRecord = useMutation(
    todaySaveOptions<UpdateRecordInput>(queryClient, locationId, {
      send: async (input, signal) =>
        fetchJson(
          locationScopedPath(locationId, "today/records", `/${input.recordId}`),
          checkRecordResponseSchema,
          {
            method: "PUT",
            headers: JSON_HEADERS,
            body: JSON.stringify(checkRecordInputSchema.parse(input)),
            signal,
          },
        ),
      patch: (day, input) => applyOptimisticRecord(day, input, currentUserId),
    }),
  );

  const voidRecord = useMutation(
    todaySaveOptions<VoidRecordInput>(queryClient, locationId, {
      send: async (input, signal) =>
        fetchJson(
          locationScopedPath(locationId, "today/records", `/${input.recordId}`),
          checkRecordResponseSchema,
          { method: "DELETE", signal },
        ),
      patch: (day, input) => applyOptimisticVoid(day, input.key),
    }),
  );

  // Not optimistic: there is no item to patch until the server has created it.
  const createEntry = useMutation(
    todaySaveOptions<CreateEntryInput>(queryClient, locationId, {
      send: async (input, signal) =>
        fetchJson(
          locationScopedPath(
            locationId,
            "today/checks",
            `/${input.checkId}/records`,
          ),
          checkRecordResponseSchema,
          {
            method: "POST",
            headers: JSON_HEADERS,
            body: JSON.stringify(onDemandRecordInputSchema.parse(input)),
            signal,
          },
        ),
    }),
  );

  const reloadDay = (date: string): Promise<void> =>
    reloadToday(queryClient, locationId, date);

  return { createRecord, updateRecord, voidRecord, createEntry, reloadDay };
}
