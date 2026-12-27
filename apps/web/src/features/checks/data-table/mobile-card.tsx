"use client";

import type { CheckCategory } from "@haccp/shared";
import { useTranslations } from "next-intl";
import { MobileListRow } from "@/components/ui/data-table/data-table-mobile-list";
import type { DataTableRow } from "@/components/ui/data-table/table-features";
import { CHECK_CATEGORY_ICONS } from "@/features/checks/lib/category-icon";
import type { ScheduleLabels } from "@/features/checks/hooks/use-schedule-labels";
import type { CheckRow } from "../lib/check-rows";
import { scheduleLines } from "../components/when-summary";

type ChecksMobileCardProps = {
  row: DataTableRow<CheckRow>;
  labels: ScheduleLabels;
  categoryLabels: Record<CheckCategory, string>;
};

export function ChecksMobileCard({
  row,
  labels,
  categoryLabels,
}: ChecksMobileCardProps) {
  const t = useTranslations("ChecksPage");
  const check = row.original;
  const Icon = CHECK_CATEGORY_ICONS[check.check.category];
  const lines = scheduleLines(check, labels);
  const when =
    check.mode === "on_demand"
      ? t("mode.onDemand")
      : check.mode === "unscheduled"
        ? t("mode.unscheduled")
        : lines.length > 1
          ? t("scheduleCount", { count: lines.length })
          : (lines[0] ?? "");

  return (
    <MobileListRow
      leading={<Icon className="size-5 text-muted-foreground" aria-hidden />}
      title={check.check.name}
      subtitle={`${categoryLabels[check.check.category]} · ${when}`}
    />
  );
}
