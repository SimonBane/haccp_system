"use client";

import type { LocationResponse } from "@haccp/shared";
import type { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableRowActions } from "@/components/ui/data-table/data-table-row-actions";
import type { GetRowActions } from "@/components/ui/data-table/row-action";
import type { DataTableColumnDef } from "@/components/ui/data-table/table-features";

type LocationsTranslations = ReturnType<
  typeof useTranslations<"LocationsPage">
>;

type GetColumnsParams = {
  t: LocationsTranslations;
  getRowActions: GetRowActions<LocationResponse>;
};

export function getColumns({
  t,
  getRowActions,
}: GetColumnsParams): DataTableColumnDef<LocationResponse>[] {
  return [
    {
      accessorKey: "name",
      enableHiding: false,
      meta: { view_label: t("columns.name") },
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("columns.name")} />
      ),
      cell: ({ row }) => <div>{row.getValue("name")}</div>,
    },
    {
      id: "default",
      accessorKey: "isDefault",
      enableSorting: false,
      meta: { view_label: t("columns.default") },
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("columns.default")} />
      ),
      cell: ({ row }) =>
        row.original.isDefault ? (
          <Badge variant="secondary">{t("status.default")}</Badge>
        ) : null,
      sortFn: (rowA, rowB) =>
        Number(rowB.original.isDefault) - Number(rowA.original.isDefault),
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
