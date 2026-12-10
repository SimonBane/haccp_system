"use client";

import type { FormCategory } from "@haccp/shared";
import { useTranslations } from "next-intl";
import { useCallback, useMemo } from "react";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableAddButton } from "@/components/ui/data-table/data-table-add-button";
import { useScheduleLabels } from "@/features/task-templates/hooks/use-schedule-labels";
import type { CheckRow } from "../lib/check-rows";
import { getColumns } from "./columns";
import { ChecksMobileCard } from "./mobile-card";
import { getCheckRowActions } from "./row-actions";

type ChecksDataProps = {
  rows: CheckRow[];
  categoryLabels: Record<FormCategory, string>;
  onAdd: () => void;
  onEdit: (row: CheckRow) => void;
  onDuplicate: (row: CheckRow) => void;
  onDelete: (row: CheckRow) => void;
};

export function ChecksData({
  rows,
  categoryLabels,
  onAdd,
  onEdit,
  onDuplicate,
  onDelete,
}: ChecksDataProps) {
  const t = useTranslations("ChecksPage");
  const tTable = useTranslations("DataTable");
  const labels = useScheduleLabels();

  const getRowActions = useMemo(
    () => getCheckRowActions({ t, onEdit, onDuplicate, onDelete }),
    [t, onEdit, onDuplicate, onDelete],
  );

  const columns = useMemo(
    () => getColumns({ t, labels, categoryLabels, getRowActions }),
    [t, labels, categoryLabels, getRowActions],
  );

  const renderMobileRow = useCallback(
    (row: Parameters<typeof ChecksMobileCard>[0]["row"]) => (
      <ChecksMobileCard
        row={row}
        labels={labels}
        categoryLabels={categoryLabels}
      />
    ),
    [labels, categoryLabels],
  );

  return (
    <DataTable
      columns={columns}
      data={rows}
      enableSearch
      searchColumn="name"
      searchPlaceholder={t("searchPlaceholder")}
      emptyMessage={t("emptyTitle")}
      emptyDescription={t("emptyDescription")}
      emptyAction={<DataTableAddButton onClick={onAdd} label={t("add")} />}
      noResultsMessage={tTable("noResults")}
      enablePagination
      pageSize={10}
      enableColumnVisibility
      getRowId={(row) => row.form.id}
      toolbar={<DataTableAddButton onClick={onAdd} label={t("add")} />}
      onRowClick={(row) => onEdit(row.original)}
      renderMobileRow={renderMobileRow}
      getRowActions={(row) => getRowActions(row.original)}
      getRowLabel={(row) => row.original.form.name}
    />
  );
}
