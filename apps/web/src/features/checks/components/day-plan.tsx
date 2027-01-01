"use client";

import {
  CHECK_SCHEDULE_ALL_WEEKDAYS,
  getWeekdayFromDate,
  sortScheduledTimes,
  zonedDateString,
  type CheckAppliesTo,
  type CheckScheduleResponse,
  type CheckScheduleWeekday,
  currentInstant,
} from "@haccp/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  DayStrip,
  HOUR_MARKS,
  HourRuler,
  TimelineLegend,
} from "@/features/checks/components/day-timeline";
import { useScheduleLabels } from "@/features/checks/hooks/use-schedule-labels";
import { windowOf } from "@/features/checks/lib/completion-window";
import { buildTimeline } from "@/features/checks/lib/schedule";
import { checksPerDay } from "@/features/checks/lib/schedule-summary";
import { useOrgTimeZone } from "@/features/tenant/use-org-timezone";

type DayPlanProps = {
  items: CheckScheduleResponse[];
  appliesToOf: (schedule: CheckScheduleResponse) => CheckAppliesTo | null;
  onEdit: (schedule: CheckScheduleResponse) => void;
};

/** Every check of the chosen weekday on one 24 h strip per schedule, so gaps and busy hours stand out. */
export function DayPlan({ items, appliesToOf, onEdit }: DayPlanProps) {
  const t = useTranslations("ChecksPage.schedule");
  const labels = useScheduleLabels();
  const timeZone = useOrgTimeZone();
  const [day, setDay] = useState<CheckScheduleWeekday>(() =>
    getWeekdayFromDate(zonedDateString(currentInstant(), timeZone)),
  );

  const daySchedules = items.filter((schedule) =>
    schedule.weekdays.includes(day),
  );
  const checks = daySchedules.reduce(
    (sum, schedule) => sum + checksPerDay(schedule, appliesToOf(schedule)),
    0,
  );
  // A start-of-day window due on time draws no bar, so the legend only names bars that show.
  const hasWindow = daySchedules.some(
    (schedule) =>
      buildTimeline(schedule.scheduledTimes, windowOf(schedule)).bars.length >
      0,
  );

  return (
    <section className="flex flex-col gap-4 rounded-xl bg-card p-5 shadow-xs ring-1 ring-foreground/10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 className="font-semibold">{t(`weekdaysFull.${day}`)}</h2>
          <p className="text-[13px] text-muted-foreground">
            {t("plan.summary", { schedules: daySchedules.length, checks })}
          </p>
        </div>
        <ToggleGroup
          aria-label={t("plan.dayLabel")}
          variant="outline"
          size="sm"
          spacing={2}
          value={[day]}
          onValueChange={(next) => {
            const value = next.at(-1) as CheckScheduleWeekday | undefined;
            if (value) setDay(value);
          }}
        >
          {CHECK_SCHEDULE_ALL_WEEKDAYS.map((weekday) => (
            <ToggleGroupItem
              key={weekday}
              value={weekday}
              aria-label={t(`weekdaysFull.${weekday}`)}
            >
              {t(`weekdaysShort.${weekday}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <div className="overflow-x-auto">
        <div className="flex min-w-[820px] flex-col">
          <div className="grid grid-cols-[15rem_minmax(0,1fr)] gap-4 border-b pb-2">
            <span className="text-xs text-muted-foreground">
              {t("plan.check")}
            </span>
            <HourRuler hours={HOUR_MARKS.wide} />
          </div>
          {daySchedules.map((schedule) => {
            const window = windowOf(schedule);
            const times = sortScheduledTimes([...schedule.scheduledTimes]);
            return (
              // oxlint-disable-next-line eslint-js/no-restricted-syntax -- a whole-row target
              <button
                key={schedule.id}
                type="button"
                onClick={() => onEdit(schedule)}
                className="grid cursor-pointer grid-cols-[15rem_minmax(0,1fr)] items-center gap-4 border-b py-2.5 text-left outline-none hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-sm font-medium">
                    {schedule.checkName}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t("plan.rowSub", {
                      checks: checksPerDay(schedule, appliesToOf(schedule)),
                      window: labels.window(window),
                    })}
                  </span>
                </span>
                <DayStrip
                  times={times}
                  window={window}
                  gridHours={HOUR_MARKS.wide}
                  label={`${schedule.checkName}: ${times.join(", ")}`}
                  className="h-7"
                />
              </button>
            );
          })}
          {daySchedules.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              {t("plan.empty")}
            </p>
          ) : null}
        </div>
      </div>

      {hasWindow ? (
        <TimelineLegend
          check={t("plan.legendCheck")}
          window={t("plan.legendWindow")}
        />
      ) : null}
    </section>
  );
}
