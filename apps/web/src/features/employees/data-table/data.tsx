"use client";

import type { EmployeeResponse } from "@haccp/shared";
import { useTranslations } from "next-intl";
import { useCallback, useMemo } from "react";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableAddButton } from "@/components/ui/data-table/data-table-add-button";
import { getColumns } from "@/features/employees/data-table/columns";
import { EmployeesMobileCard } from "@/features/employees/data-table/mobile-card";
import { getEmployeeRowActions } from "@/features/employees/data-table/row-actions";
import { useTenant } from "@/features/tenant/tenant-provider";
import { displayName } from "@/features/employees/utils";

type EmployeesDataProps = {
  items: EmployeeResponse[];
  /** The page filters rows itself, so an empty list says "no match" rather than "no employees". */
  searching: boolean;
  onAdd: () => void;
  onEdit: (employee: EmployeeResponse) => void;
  onInvite: (employee: EmployeeResponse) => void;
  onRevokeInvitation: (employee: EmployeeResponse) => void;
  onDelete: (employee: EmployeeResponse) => void;
};

export function EmployeesData({
  items,
  searching,
  onAdd,
  onEdit,
  onInvite,
  onRevokeInvitation,
  onDelete,
}: EmployeesDataProps) {
  const t = useTranslations("EmployeesPage");
  const tTable = useTranslations("DataTable");
  const { organization } = useTenant();
  const showLocationsColumn = organization.multipleLocationsEnabled;

  const getRowActions = useMemo(
    () =>
      getEmployeeRowActions({
        t,
        onEdit,
        onInvite,
        onRevokeInvitation,
        onDelete,
      }),
    [t, onEdit, onInvite, onRevokeInvitation, onDelete],
  );

  const columns = useMemo(
    () => getColumns({ t, showLocationsColumn, getRowActions }),
    [t, showLocationsColumn, getRowActions],
  );

  const renderMobileRow = useCallback(
    (row: Parameters<typeof EmployeesMobileCard>[0]["row"]) => (
      <EmployeesMobileCard row={row} t={t} />
    ),
    [t],
  );

  return (
    <DataTable
      columns={columns}
      data={items}
      emptyMessage={searching ? tTable("noResults") : t("emptyTitle")}
      emptyAction={
        searching ? undefined : (
          <DataTableAddButton onClick={onAdd} label={t("add")} />
        )
      }
      enablePagination
      pageSize={10}
      onRowClick={(row) => onEdit(row.original)}
      renderMobileRow={renderMobileRow}
      getRowActions={(row) => getRowActions(row.original)}
      getRowLabel={(row) => displayName(row.original)}
    />
  );
}
