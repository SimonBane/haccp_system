"use client";

import type {
  CheckVersionSummary,
  RecordItem,
  RecordsListResponse,
} from "@haccp/shared";
import { PrinterIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { ApiQueryError } from "@/components/api-query-error";
import { MobileHeaderActions } from "@/components/layout/shell-slots";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { DataTableSkeleton } from "@/components/ui/data-table/data-table-skeleton";
import type { GridFilterState } from "@/components/ui/data-table/server-grid/types";
import { useIsMobile } from "@/hooks/use-mobile";
import { RecordSheet } from "@/features/records/components/record-sheet";
import { RecordsDateRangeControl } from "@/features/records/components/records-date-range";
import { RecordsMobileList } from "@/features/records/components/records-mobile-list";
import { RecordsPrintDialog } from "@/features/records/components/records-print-dialog";
import { RecordsData } from "@/features/records/data-table/data";
import { useRecordFormat } from "@/features/records/hooks/use-record-format";
import { useRecordsFilterOptions } from "@/features/records/hooks/use-records-filter-options";
import { useRecordsGrid } from "@/features/records/hooks/use-records-grid";
import { useRecordsList } from "@/features/records/hooks/use-records-list";
import {
  isSameRecordsRange,
  recordsRangeError,
} from "@/features/records/lib/date-range";
import { findOpenRow } from "@/features/records/lib/record-view";
import {
  buildRecordsFilterDefinitions,
  RECORDS_FACET_KEYS,
} from "@/features/records/lib/records-filters";
import type { RecordsDateRange } from "@/features/records/lib/records-grid-config";
import { shownRange } from "@/features/records/lib/shown-range";
import { useTenant } from "@/features/tenant/tenant-provider";
import { useOrgToday } from "@/features/tenant/use-org-today";
import { cn } from "@/lib/utils";

type RecordsViewProps = {
  initialPage: RecordsListResponse;
  initialLocationId: string;
  initialRange: RecordsDateRange;
  /** ISO text: a Temporal value can't cross from the server to the browser. */
  initialNow: string;
};

export function RecordsView({
  initialPage,
  initialLocationId,
  initialRange,
  initialNow,
}: RecordsViewProps) {
  const t = useTranslations("RecordsPage");
  const tReport = useTranslations("RecordsReportPage");
  const isMobile = useIsMobile();
  const { organization, selectedLocation, locations } = useTenant();
  const filterOptions = useRecordsFilterOptions();

  const { today } = useOrgToday(initialNow);
  const [chosen, setChosen] = useState<RecordsDateRange | null>(null);
  const range = shownRange(chosen, today);
  const setRange = (next: RecordsDateRange) => {
    if (recordsRangeError(next, today) || isSameRecordsRange(range, next)) {
      return;
    }
    setChosen(next);
  };

  // One layout is on screen at a time, so only its query runs.
  const grid = useRecordsGrid({
    initialPage,
    initialLocationId,
    initialRange,
    initialNow,
    range,
    enabled: !isMobile,
  });
  const list = useRecordsList({
    initialPage,
    initialLocationId,
    initialRange,
    initialNow,
    range,
    enabled: isMobile,
  });
  const active = isMobile
    ? {
        items: list.items,
        checkVersions: list.checkVersions,
        datasetKey: list.datasetKey,
      }
    : {
        items: grid.items,
        checkVersions: grid.checkVersions,
        datasetKey: grid.datasetKey,
      };
  const [printOpen, setPrintOpen] = useState(false);
  const openPrint = () => setPrintOpen(true);

  const [detail, setDetail] = useState<{
    item: RecordItem;
    checkVersion: CheckVersionSummary | null;
    datasetKey: string;
    open: boolean;
  } | null>(null);
  // Derived, not an effect: a new range, filter, sort, page or location replaces the rows behind an open record.
  const detailOpen =
    detail !== null && detail.open && detail.datasetKey === active.datasetKey;
  const openDetail = (item: RecordItem) =>
    setDetail({
      item,
      checkVersion: active.checkVersions[item.checkVersionId] ?? null,
      datasetKey: active.datasetKey,
      open: true,
    });
  // The open record follows its row, and stays as last seen once a reload moves it off the page.
  const openRow = detail ? findOpenRow(active.items, detail.item) : null;
  if (detail && openRow && openRow !== detail.item) {
    setDetail({
      ...detail,
      item: openRow,
      checkVersion: active.checkVersions[openRow.checkVersionId] ?? null,
    });
  }
  const format = useRecordFormat({
    checkVersions: detail?.checkVersion
      ? {
          [detail.item.checkVersionId]: detail.checkVersion,
          ...active.checkVersions,
        }
      : active.checkVersions,
    today,
  });
  // Only `open` is cleared — dropping the item would cut the exit transition short.
  const closeDetail = () =>
    setDetail((current) => (current ? { ...current, open: false } : current));

  const filterDefinitions = buildRecordsFilterDefinitions({
    options: filterOptions.data,
    labels: {
      check: t("filters.check"),
      target: t("filters.target"),
      recordedBy: t("filters.recordedBy"),
      status: t("filters.status"),
      statusOptions: {
        passed: t("outcome.passed"),
        attention: t("outcome.attention"),
        recorded: t("outcome.recorded"),
        missed: t("outcome.missed"),
        voided: t("outcome.voided"),
        open: t("outcome.open"),
      },
      archived: (name) => t("filters.archived", { name }),
      unknownUser: tReport("unknownUser"),
    },
  });

  // The print dialog follows the item facets only; status and search never narrow a journal.
  const gridFilters = grid.server.filters;
  const printFilters: GridFilterState = {};
  if (!isMobile) {
    for (const key of RECORDS_FACET_KEYS) {
      if (gridFilters[key]) printFilters[key] = gridFilters[key];
    }
  }

  const multipleLocations =
    organization.multipleLocationsEnabled && locations.length > 1;

  const dateControl = (
    <RecordsDateRangeControl range={range} today={today} onChange={setRange} />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5">
      <PageHeader
        title={t("title")}
        description={t("description", { location: selectedLocation.name })}
        actions={
          isMobile ? null : (
            <Button type="button" onClick={openPrint}>
              <PrinterIcon data-icon="inline-start" />
              {t("printReport")}
            </Button>
          )
        }
      />
      {isMobile ? (
        <MobileHeaderActions>
          <Button
            type="button"
            variant="outline"
            size="icon-lg"
            aria-label={t("printReport")}
            className="shrink-0 border-sidebar-border bg-transparent text-foreground shadow-none hover:bg-transparent"
            onClick={openPrint}
          >
            <PrinterIcon className="size-5" />
          </Button>
        </MobileHeaderActions>
      ) : null}

      {isMobile ? (
        <div className="flex flex-col gap-4">
          {dateControl}
          {list.isPending ? (
            <div className="flex flex-col gap-4" aria-busy="true">
              {Array.from({ length: 2 }, (_, index) => (
                <Skeleton key={index} className="h-56 w-full rounded-xl" />
              ))}
            </div>
          ) : list.isError ? (
            <ApiQueryError
              error={list.error}
              onRetry={() => void list.refetch()}
            />
          ) : list.items.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>{t("empty.rangeTitle")}</EmptyTitle>
                <EmptyDescription>
                  {t("empty.rangeDescription")}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div
              className={cn(
                "flex flex-col gap-4 transition-opacity",
                list.isPlaceholderData && "opacity-60",
              )}
            >
              <RecordsMobileList
                items={list.items}
                format={format}
                onOpen={openDetail}
              />
              {list.hasMore ? (
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="h-11 w-full"
                  disabled={list.isFetchingMore}
                  onClick={list.showMore}
                >
                  {t("showMore")}
                </Button>
              ) : null}
            </div>
          )}
        </div>
      ) : grid.isLoading ? (
        <DataTableSkeleton columns={6} />
      ) : grid.isError ? (
        <ApiQueryError error={grid.error} onRetry={() => void grid.refetch()} />
      ) : (
        <RecordsData
          items={grid.items}
          server={grid.server}
          filters={filterDefinitions}
          format={format}
          selectedId={detailOpen ? (detail?.item.id ?? null) : null}
          onOpen={openDetail}
          toolbar={dateControl}
        />
      )}

      <RecordsPrintDialog
        open={printOpen}
        onOpenChange={setPrintOpen}
        range={range}
        today={today}
        filters={printFilters}
      />

      <RecordSheet
        open={detailOpen}
        onOpenChange={(open) => {
          if (!open) closeDetail();
        }}
        item={detail?.item ?? null}
        siblings={active.items}
        onNavigate={openDetail}
        checkVersion={detail?.checkVersion ?? null}
        format={format}
        locationName={multipleLocations ? selectedLocation.name : null}
      />
    </div>
  );
}
