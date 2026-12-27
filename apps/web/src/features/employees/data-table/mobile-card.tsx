"use client";

import { ORG_ROLE, type EmployeeResponse } from "@haccp/shared";
import type { useTranslations } from "next-intl";
import { MobileListRow } from "@/components/ui/data-table/data-table-mobile-list";
import type { DataTableRow } from "@/components/ui/data-table/table-features";
import {
  EmployeeAvatar,
  EmployeeStatusBadge,
} from "@/features/employees/presentation";
import {
  displayName,
  employeeSubtitle,
  hasAppAccess,
} from "@/features/employees/utils";

type EmployeesTranslations = ReturnType<
  typeof useTranslations<"EmployeesPage">
>;

type EmployeesMobileRowProps = {
  row: DataTableRow<EmployeeResponse>;
  t: EmployeesTranslations;
};

export function EmployeesMobileCard({ row, t }: EmployeesMobileRowProps) {
  const employee = row.original;
  const role =
    employee.role === ORG_ROLE.ADMIN ? t("roles.admin") : t("roles.member");

  return (
    <MobileListRow
      leading={<EmployeeAvatar employee={employee} size="md" />}
      title={displayName(employee)}
      subtitle={[employeeSubtitle(employee), hasAppAccess(employee) ? role : ""]
        .filter(Boolean)
        .join(" · ")}
      trailing={<EmployeeStatusBadge employee={employee} />}
    />
  );
}
