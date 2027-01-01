"use client";

import {
  recordsListResponseSchema,
  type CheckVersionSummaryMap,
  type RecordItem,
  type RecordsListResponse,
} from "@haccp/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useServerDataGrid } from "@/components/ui/data-table/server-grid/use-server-data-grid";
import { useRecordsReloads } from "@/features/records/hooks/use-records-reloads";
import { isSameRecordsRange } from "@/features/records/lib/date-range";
import {
  RECORDS_GRID_CAPABILITIES,
  RECORDS_LIST_SORT,
  RECORDS_PAGE_SIZE,
  recordsDatasetKey,
  recordsGridQueryString,
  type RecordsDateRange,
  type RecordsSeed,
} from "@/features/records/lib/records-grid-config";
import { useLocation } from "@/features/tenant/tenant-provider";
import { isSavingToday } from "@/features/today/lib/today-saves";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { seededAt } from "@/lib/api/last-change";
import { locationScopedPath } from "@/lib/api/paths";
import { queryKeys } from "@/lib/api/query-keys";
import { withReadLimit } from "@/lib/api/read-limit";
import { useRowsAreOld } from "@/lib/api/use-rows-are-old";

const EMPTY_CHECK_VERSIONS: CheckVersionSummaryMap = {};

export type UseRecordsGridOptions = {
  seed: RecordsSeed | null;
  range: RecordsDateRange;
  enabled: boolean;
};

/** The desktop table: the shared server grid, with the date range as part of its scope. */
export function useRecordsGrid(options: UseRecordsGridOptions) {
  const { locationId } = useLocation();
  const { fetchJson } = useAuthenticatedFetch();
  const reloads = useRecordsReloads();
  const queryClient = useQueryClient();
  const { seed, range } = options;

  // The range belongs to the scope, so a new range starts on page one with no stale rows.
  const queryKeyRoot = queryKeys.recordsGrid(
    locationId,
    range.dateFrom,
    range.dateTo,
  );

  const fetcher = ({
    queryString,
    signal,
  }: {
    queryString: string;
    signal: AbortSignal;
  }) =>
    withReadLimit(
      (limited) =>
        fetchJson(
          `${locationScopedPath(locationId, "records")}?${recordsGridQueryString(range, queryString)}`,
          recordsListResponseSchema,
          { signal: limited },
        ),
      signal,
    );

  const grid = useServerDataGrid<RecordItem, RecordsListResponse>({
    scopeKey: `${locationId}|${range.dateFrom}|${range.dateTo}`,
    queryKeyRoot,
    defaultSort: RECORDS_LIST_SORT,
    defaultPageSize: RECORDS_PAGE_SIZE,
    capabilities: RECORDS_GRID_CAPABILITIES,
    getRowId: (item) => item.id,
    // The server render answers the initial range only.
    initialPage:
      seed && isSameRecordsRange(range, seed.initialRange)
        ? seed.initial.data
        : undefined,
    initialScopeKey: seed
      ? `${seed.initialLocationId}|${seed.initialRange.dateFrom}|${seed.initialRange.dateTo}`
      : undefined,
    initialPageAt: seed
      ? () =>
          seededAt(
            queryClient,
            queryKeys.records(seed.initialLocationId),
            seed.initial.readAt,
          )
      : undefined,
    fetcher,
    reloads,
    enabled: options.enabled,
  });

  const areOld = useRowsAreOld(grid.queryKey, grid.loaded, () =>
    isSavingToday(queryClient, locationId),
  );

  return {
    ...grid,
    isLoading: grid.isLoading || areOld,
    checkVersions: grid.page?.checkVersions ?? EMPTY_CHECK_VERSIONS,
    datasetKey: recordsDatasetKey({ locationId, range, request: grid.request }),
  };
}
