"use client";

import type { CheckCategory } from "@haccp/shared";
import type { useTranslations } from "next-intl";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableRowActions } from "@/components/ui/data-table/data-table-row-actions";
import type { GetRowActions } from "@/components/ui/data-table/row-action";
import type { DataTableColumnDef } from "@/components/ui/data-table/table-features";
import { CHECK_CATEGORY_ICONS } from "@/features/checks/lib/category-icon";
import type { ScheduleLabels } from "@/features/checks/hooks/use-schedule-labels";
import type { CheckRow } from "../lib/check-rows";
import { WhenSummary } from "../components/when-summary";

type ChecksTranslations = ReturnType<typeof useTranslations<"ChecksPage">>;

type GetColumnsParams = {
  t: ChecksTranslations;
  labels: ScheduleLabels;
  categoryLabels: Record<CheckCategory, string>;
  getRowActions: GetRowActions<CheckRow>;
};

export function getColumns({
  t,
  labels,
  categoryLabels,
  getRowActions,
}: GetColumnsParams): DataTableColumnDef<CheckRow>[] {
  return [
    {
      id: "name",
      accessorFn: (row) => row.check.name,
      enableHiding: false,
      meta: { view_label: t("columns.name") },
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("columns.name")} />
      ),
      cell: ({ row }) => {
        const Icon = CHECK_CATEGORY_ICONS[row.original.check.category];
        return (
          <div className="flex min-w-0 items-center gap-3">
            <span
              aria-hidden
              className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted"
            >
              <Icon className="size-4" />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium">
                {row.original.check.name}
              </span>
              <span className="truncate text-xs text-muted-foreground">
                {categoryLabels[row.original.check.category]}
              </span>
            </span>
          </div>
        );
      },
    },
    {
      id: "when",
      accessorFn: (row) => row.mode,
      enableSorting: false,
      meta: { view_label: t("columns.when") },
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("columns.when")} />
      ),
      cell: ({ row }) => <WhenSummary row={row.original} labels={labels} />,
    },
    {
      id: "actions",
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) => (
        <DataTableRowActions
          srLabel={t("openMenu")}
          actions={getRowActions(row.original)}
        />
      ),
    },
  ];
}
