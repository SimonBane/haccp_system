"use client";

import { sortScheduledTimes } from "@haccp/shared";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import type { ScheduleLabels } from "@/features/task-templates/hooks/use-schedule-labels";
import { checksPerDay } from "@/features/task-templates/lib/task-summary";
import type { CheckRow } from "../lib/check-rows";

const SHOWN_SCHEDULES = 2;

/** One line per schedule ("Mon–Sat · 09:00, 15:00"); the rest fold into "+N more". */
export function scheduleLines(row: CheckRow, labels: ScheduleLabels): string[] {
  return row.schedules.map(
    (schedule) =>
      `${labels.days(schedule.weekdays)} · ${labels.times(sortScheduledTimes([...schedule.scheduledTimes]), 3)}`,
  );
}

export function WhenSummary({
  row,
  labels,
}: {
  row: CheckRow;
  labels: ScheduleLabels;
}) {
  const t = useTranslations("ChecksPage");

  if (row.mode === "on_demand") {
    return <Badge variant="secondary">{t("mode.onDemand")}</Badge>;
  }

  if (row.mode === "unscheduled") {
    return (
      <span className="text-muted-foreground">
        {row.elsewhereCount > 0
          ? t("mode.elsewhereOnly")
          : t("mode.unscheduled")}
      </span>
    );
  }

  const lines = scheduleLines(row, labels);
  const perDay = row.schedules.reduce(
    (sum, schedule) => sum + checksPerDay(schedule, row.form.appliesTo),
    0,
  );
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      {lines.slice(0, SHOWN_SCHEDULES).map((line, index) => (
        <span key={row.schedules[index]!.id} className="truncate">
          {line}
        </span>
      ))}
      <span className="text-xs text-muted-foreground">
        {[
          lines.length > SHOWN_SCHEDULES
            ? t("moreSchedules", { count: lines.length - SHOWN_SCHEDULES })
            : null,
          t("checksPerDay", { count: perDay }),
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
    </div>
  );
}
