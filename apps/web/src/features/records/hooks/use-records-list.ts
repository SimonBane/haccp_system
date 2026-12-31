"use client";

import {
  recordsListResponseSchema,
  type CheckVersionSummaryMap,
  type RecordItem,
  type RecordsListResponse,
} from "@haccp/shared";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useRecordsReloads } from "@/features/records/hooks/use-records-reloads";
import { useLocation } from "@/features/tenant/tenant-provider";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { seededAt } from "@/lib/api/last-change";
import type { Read } from "@/lib/api/page-loaded-at";
import { locationScopedPath } from "@/lib/api/paths";
import { queryKeys } from "@/lib/api/query-keys";
import { withReadLimit } from "@/lib/api/read-limit";
import {
  RECORDS_PAGE_SIZE,
  recordsListBaseQuery,
  recordsPageQueryString,
  shouldSeedRecordsPage,
  type RecordsDateRange,
} from "@/features/records/lib/records-grid-config";

export type UseRecordsListOptions = {
  initial: Read<RecordsListResponse>;
  initialLocationId: string;
  initialRange: RecordsDateRange;
  range: RecordsDateRange;
  enabled: boolean;
};

/** The phone's list: every page loaded so far, grown by "Show more". */
export function useRecordsList(options: UseRecordsListOptions) {
  const { locationId } = useLocation();
  const { fetchJson } = useAuthenticatedFetch();
  const reloads = useRecordsReloads();
  const queryClient = useQueryClient();
  const { range } = options;

  const baseQuery = recordsListBaseQuery({ range, filters: {} });
  const initialBaseQuery = recordsListBaseQuery({
    range: options.initialRange,
    filters: {},
  });
  const seeded = shouldSeedRecordsPage({
    locationId,
    initialLocationId: options.initialLocationId,
    baseQuery,
    initialBaseQuery,
  });

  const query = useInfiniteQuery({
    queryKey: queryKeys.recordsList(locationId, baseQuery),
    queryFn: ({ pageParam, signal }) =>
      withReadLimit(
        (limited) =>
          fetchJson(
            `${locationScopedPath(locationId, "records")}?${recordsPageQueryString(baseQuery, pageParam)}`,
            recordsListResponseSchema,
            { signal: limited },
          ),
        signal,
      ),
    ...reloads,
    initialPageParam: 1,
    getNextPageParam: (lastPage, pages) =>
      pages.length * RECORDS_PAGE_SIZE < lastPage.total
        ? pages.length + 1
        : undefined,
    initialData: seeded
      ? { pages: [options.initial.data], pageParams: [1] }
      : undefined,
    initialDataUpdatedAt: () =>
      seededAt(queryClient, options.initialLocationId, options.initial.readAt),
    // Keeps the last rows on screen while a new range loads, never another location's.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === locationId ? previous : undefined,
    enabled: options.enabled,
  });

  const pages = query.data?.pages ?? [];
  const checkVersions: CheckVersionSummaryMap = Object.fromEntries(
    pages.flatMap((page) => Object.entries(page.checkVersions)),
  );
  const items: RecordItem[] = pages.flatMap((page) => page.items);

  const showMore = async () => {
    // Fetching the next page would cancel a running reload, and leave its rows out.
    if (query.isFetching) await query.refetch({ cancelRefetch: false });
    await query.fetchNextPage();
  };

  return {
    items,
    checkVersions,
    showMore: () => void showMore(),
    hasMore: Boolean(query.hasNextPage),
    isFetchingMore: query.isFetchingNextPage,
    isPending: query.isPending,
    isError: query.isLoadingError,
    isPlaceholderData: query.isPlaceholderData,
    error: query.error,
    refetch: query.refetch,
    /** Changes whenever the rows behind an open record could be different ones. */
    datasetKey: `${locationId}|${baseQuery}`,
  };
}
