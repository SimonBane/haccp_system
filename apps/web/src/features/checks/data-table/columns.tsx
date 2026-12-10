"use client";

import type { FormCategory } from "@haccp/shared";
import type { ColumnDef } from "@tanstack/react-table";
import type { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableRowActions } from "@/components/ui/data-table/data-table-row-actions";
import type { GetRowActions } from "@/components/ui/data-table/row-action";
import { FORM_CATEGORY_ICONS } from "@/features/forms/lib/category-icon";
import type { ScheduleLabels } from "@/features/task-templates/hooks/use-schedule-labels";
import type { CheckRow } from "../lib/check-rows";
import { WhenSummary } from "../components/when-summary";

type ChecksTranslations = ReturnType<typeof useTranslations<"ChecksPage">>;

type GetColumnsParams = {
  t: ChecksTranslations;
  labels: ScheduleLabels;
  categoryLabels: Record<FormCategory, string>;
  getRowActions: GetRowActions<CheckRow>;
};

export function getColumns({
  t,
  labels,
  categoryLabels,
  getRowActions,
}: GetColumnsParams): ColumnDef<CheckRow>[] {
  return [
    {
      id: "name",
      accessorFn: (row) => row.form.name,
      enableHiding: false,
      meta: { view_label: t("columns.name") },
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("columns.name")} />
      ),
      cell: ({ row }) => {
        const Icon = FORM_CATEGORY_ICONS[row.original.form.category];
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
                {row.original.form.name}
              </span>
              <span className="truncate text-xs text-muted-foreground">
                {categoryLabels[row.original.form.category]}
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
      id: "version",
      accessorFn: (row) => row.form.latestVersion.version,
      enableSorting: false,
      meta: { view_label: t("columns.version") },
      header: () => t("columns.version"),
      cell: ({ row }) => (
        <Badge variant="outline" className="tabular-nums">
          {t("versionBadge", {
            version: row.original.form.latestVersion.version,
          })}
        </Badge>
      ),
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
