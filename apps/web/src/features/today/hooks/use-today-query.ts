"use client";

import type { TodayResponse } from "@haccp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "@/features/tenant/tenant-provider";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { pageLoadedAt } from "@/lib/api/page-loaded-at";
import { queryKeys } from "@/lib/api/query-keys";
import { useLiveStatus } from "@/lib/live/live-provider";
import { readToday } from "../lib/read-today";
import { todayRefetchOptions } from "../lib/today-reloads";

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
    ...todayRefetchOptions(queryClient, locationId, liveStatus),
    staleTime: 15_000,
    placeholderData: (previousData, previousQuery) => {
      if (previousQuery?.queryKey[1] !== locationId) {
        return undefined;
      }

      return previousData;
    },
  });
}
