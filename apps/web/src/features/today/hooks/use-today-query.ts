"use client";

import type { TodayResponse } from "@haccp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "@/features/tenant/tenant-provider";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import { useLiveStatus } from "@/lib/live/live-provider";
import { pageLoadedAt, readToday } from "../lib/read-today";
import { todayBackupInterval } from "../lib/today-reloads";
import { isSavingToday } from "../lib/today-saves";

type UseTodayQueryOptions = {
  initialData?: TodayResponse;
  initialLocationId?: string;
  /** When the server made the page. */
  initialNow?: string;
  enabled?: boolean;
};

export function useTodayQuery(date: string, options?: UseTodayQueryOptions) {
  const initialNow = options?.initialNow;
  const { locationId } = useLocation();
  const { fetchJson } = useAuthenticatedFetch();
  const queryClient = useQueryClient();
  const liveStatus = useLiveStatus();
  // A reload could bring back the day from before a save; the last save reloads anyway.
  const unlessSaving = () => !isSavingToday(queryClient, locationId);

  const initialData =
    options?.initialData &&
    options.initialData.date === date &&
    locationId === options.initialLocationId
      ? options.initialData
      : undefined;

  return useQuery({
    queryKey: queryKeys.today(locationId, date),
    // Without TanStack's signal: consuming it would change what cancelling and unmounting do.
    queryFn: () => readToday(fetchJson, locationId, date),
    initialData,
    initialDataUpdatedAt: () =>
      initialNow === undefined ? undefined : pageLoadedAt(initialNow),
    meta: { quietRefetch: true },
    enabled: options?.enabled ?? true,
    // Shared across tablets, so it reloads unasked, by the clock too: a live message can get lost.
    refetchInterval: () =>
      todayBackupInterval(queryClient, locationId, liveStatus),
    refetchOnWindowFocus: unlessSaving,
    refetchOnReconnect: unlessSaving,
    staleTime: 15_000,
    placeholderData: (previousData, previousQuery) => {
      if (previousQuery?.queryKey[1] !== locationId) {
        return undefined;
      }

      return previousData;
    },
  });
}
