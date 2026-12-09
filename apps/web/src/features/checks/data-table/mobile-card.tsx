"use client";

import type { FormCategory } from "@haccp/shared";
import type { Row } from "@tanstack/react-table";
import { useTranslations } from "next-intl";
import { MobileListRow } from "@/components/ui/data-table/data-table-mobile-list";
import { FORM_CATEGORY_ICONS } from "@/features/forms/lib/category-icon";
import type { ScheduleLabels } from "@/features/task-templates/hooks/use-schedule-labels";
import type { CheckRow } from "../lib/check-rows";
import { scheduleLines } from "../components/when-summary";

type ChecksMobileCardProps = {
  row: Row<CheckRow>;
  labels: ScheduleLabels;
  categoryLabels: Record<FormCategory, string>;
};

export function ChecksMobileCard({
  row,
  labels,
  categoryLabels,
}: ChecksMobileCardProps) {
  const t = useTranslations("ChecksPage");
  const check = row.original;
  const Icon = FORM_CATEGORY_ICONS[check.form.category];
  const lines = scheduleLines(check, labels);
  const when =
    check.mode === "on_demand"
      ? t("mode.onDemand")
      : check.mode === "unscheduled"
        ? check.elsewhereCount > 0
          ? t("mode.elsewhereOnly")
          : t("mode.unscheduled")
        : lines.length > 1
          ? t("scheduleCount", { count: lines.length })
          : (lines[0] ?? "");

  return (
    <MobileListRow
      leading={<Icon className="size-5 text-muted-foreground" aria-hidden />}
      title={check.form.name}
      subtitle={`${categoryLabels[check.form.category]} · ${when}`}
      trailing={
        <span className="text-xs tabular-nums text-muted-foreground">
          {t("versionBadge", { version: check.form.latestVersion.version })}
        </span>
      }
    />
  );
}
