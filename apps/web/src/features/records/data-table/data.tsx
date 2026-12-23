"use client";

import { GRID_PAGE_SIZE_OPTIONS, type RecordItem } from "@haccp/shared";
import { useTranslations } from "next-intl";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import {
  DataTable,
  type DataTableRowGroup,
} from "@/components/ui/data-table/data-table";
import type { DataTableFilterDefinition } from "@/components/ui/data-table/data-table-filter";
import type { DataTableServerConfig } from "@/components/ui/data-table/server-grid/types";
import type { DataTableRow } from "@/components/ui/data-table/table-features";
import type { RecordFormat } from "@/features/records/hooks/use-record-format";
import {
  expandRooms,
  foldRecordsByRoom,
  toggleRoom,
  type RecordsListRow,
  type RecordsRoom,
} from "@/features/records/lib/record-rooms";
import { groupRecordsByDay } from "@/features/records/lib/record-view";
import { getRecordsColumns } from "./columns";

type RecordsDataProps = {
  items: RecordItem[];
  server: DataTableServerConfig;
  filters: DataTableFilterDefinition[];
  format: RecordFormat;
  selectedId: string | null;
  onOpen: (item: RecordItem) => void;
  toolbar: ReactNode;
};

export function RecordsData({
  items,
  server,
  filters,
  format,
  selectedId,
  onOpen,
  toolbar,
}: RecordsDataProps) {
  const t = useTranslations("RecordsPage");
  const [openRooms, setOpenRooms] = useState<ReadonlySet<string>>(new Set());

  const rows = useMemo(
    () => expandRooms(foldRecordsByRoom(items), openRooms),
    [items, openRooms],
  );

  const onToggleRoom = useCallback(
    (room: RecordsRoom) => setOpenRooms((open) => toggleRoom(open, room.key)),
    [],
  );

  const columns = useMemo(
    () =>
      getRecordsColumns({
        format,
        onOpen,
        onToggleRoom,
        copy: {
          time: t("columns.time"),
          check: t("columns.check"),
          answers: t("columns.answers"),
          recordedBy: t("columns.recordedBy"),
          result: t("columns.result"),
          details: t("columns.details"),
          noReading: t("noReading"),
          notRecorded: t("notRecorded"),
          wholeRoom: t("room.wholeRoom"),
          viewRecord: (name, time) => t("viewRecord", { name, time }),
          checks: (count) => t("day.checks", { count }),
          done: (done, total) => t("checklist", { done, total }),
          people: (count) => t("room.people", { count }),
          more: (count) => t("room.more", { count }),
          outcome: (outcome) => t(`outcome.${outcome}`),
          showRoom: (name, time) => t("room.show", { name, time }),
          hideRoom: (name, time) => t("room.hide", { name, time }),
        },
      }),
    [format, onOpen, onToggleRoom, t],
  );

  const groups = useMemo(() => {
    const summaries = new Map<string, DataTableRowGroup>();
    for (const day of groupRecordsByDay(items)) {
      summaries.set(day.date, {
        key: day.date,
        label: format.longDay(day.date),
        meta: [
          t("day.checks", { count: day.items.length }),
          ...(day.attention > 0
            ? [t("day.attention", { count: day.attention })]
            : []),
        ].join(" · "),
      });
    }
    return summaries;
  }, [format, items, t]);

  const getRowGroup = useCallback(
    (row: DataTableRow<RecordsListRow>) =>
      groups.get(
        row.original.kind === "room"
          ? row.original.room.entryDate
          : row.original.item.entryDate,
      ) ?? null,
    [groups],
  );

  return (
    <DataTable
      columns={columns}
      data={rows}
      server={server}
      filters={filters}
      toolbar={toolbar}
      enableSearch
      searchPlaceholder={t("searchPlaceholder")}
      pageSizeOptions={GRID_PAGE_SIZE_OPTIONS}
      enablePagination
      enableRowSelection={false}
      enableColumnVisibility={false}
      truncateCellValue={false}
      getRowId={(row) => (row.kind === "room" ? row.room.key : row.item.id)}
      getRowGroup={getRowGroup}
      isNestedRow={(row) =>
        row.original.kind === "record" && row.original.room !== null
      }
      getRowClassName={(row) => {
        if (row.original.kind === "room") return undefined;
        if (row.original.item.id === selectedId) return "bg-muted";
        return row.original.room ? "bg-muted/30" : undefined;
      }}
      emptyMessage={t("empty.rangeTitle")}
      emptyDescription={t("empty.rangeDescription")}
      noResultsMessage={t("empty.filteredTitle")}
      onRowClick={(row) =>
        row.original.kind === "room"
          ? onToggleRoom(row.original.room)
          : onOpen(row.original.item)
      }
      getRowLabel={(row) =>
        row.original.kind === "room"
          ? row.original.room.area.name
          : format.heading(row.original.item).primary
      }
    />
  );
}
