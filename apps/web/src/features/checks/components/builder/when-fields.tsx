"use client";

import {
  CHECK_SCHEDULE_ALL_WEEKDAYS,
  CHECK_MAX_REMINDERS,
  CHECK_SCHEDULE_MAX_SCHEDULED_TIMES,
  type CheckScheduleWeekday,
} from "@haccp/shared";
import { BellIcon, CalendarIcon, Clock3Icon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Reveal } from "@/components/reveal";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { SubPanel } from "@/features/checks/components/builder/builder-section";
import { RemindersPicker } from "@/features/checks/components/builder/reminders-picker";
import { TimesPicker } from "@/features/checks/components/builder/times-picker";
import {
  daysForMode,
  daysModeOf,
  type DaysMode,
} from "@/features/checks/lib/schedule";
import {
  draftTimes,
  type ScheduleDraft,
} from "@/features/checks/lib/schedule-draft";
import { cn } from "@/lib/utils";

type WhenFieldsProps = {
  idPrefix: string;
  draft: ScheduleDraft;
  onChange: (patch: Partial<ScheduleDraft>) => void;
  daysError: boolean;
  timesError: boolean;
  /** Null when the organisation has a single location. */
  locationName: string | null;
  layout: "desktop" | "mobile";
};

const DAYS_MODES: DaysMode[] = ["every", "custom"];
const MODE_LABEL = {
  every: "everyDay",
  custom: "custom",
} as const;

export function WhenFields({
  idPrefix,
  draft,
  onChange,
  daysError,
  timesError,
  locationName,
  layout,
}: WhenFieldsProps) {
  const t = useTranslations("ChecksPage.schedule");
  const tw = useTranslations("ChecksPage.schedule.builder.when");
  const isMobile = layout === "mobile";

  // Custom stays picked while its days are edited, even when they add up to every day.
  const [customPicked, setCustomPicked] = useState(
    () => daysModeOf(draft.weekdays) === "custom",
  );
  const daysMode = customPicked ? "custom" : daysModeOf(draft.weekdays);
  const times = draftTimes(draft);
  const max = CHECK_SCHEDULE_MAX_SCHEDULED_TIMES;

  const daysLabelId = `${idPrefix}-days-label`;
  const remindersLabelId = `${idPrefix}-reminders-label`;

  return (
    <div className="flex flex-col gap-4">
      <SubPanel
        icon={CalendarIcon}
        title={tw("days")}
        titleId={daysLabelId}
        description={tw("daysDescription")}
        compact={isMobile}
      >
        <div className="flex flex-col">
          <ToggleGroup
            aria-labelledby={daysLabelId}
            variant="outline"
            spacing={2}
            className="grid w-full grid-cols-2"
            value={[daysMode]}
            onValueChange={(next) => {
              const value = next.at(-1) as DaysMode | undefined;
              if (!value) return;
              setCustomPicked(value === "custom");
              onChange({ weekdays: daysForMode(value) });
            }}
          >
            {DAYS_MODES.map((value) => (
              <ToggleGroupItem
                key={value}
                value={value}
                className="h-(--control-h) w-full"
              >
                {t(`presets.${MODE_LABEL[value]}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Reveal open={daysMode === "custom"} className="pt-3">
            <ToggleGroup
              aria-label={tw("customDays")}
              multiple
              variant="outline"
              spacing={isMobile ? 1 : 2}
              className={cn(isMobile && "w-full")}
              value={draft.weekdays}
              onValueChange={(next) =>
                onChange({
                  weekdays: CHECK_SCHEDULE_ALL_WEEKDAYS.filter((day) =>
                    (next as CheckScheduleWeekday[]).includes(day),
                  ),
                })
              }
            >
              {CHECK_SCHEDULE_ALL_WEEKDAYS.map((day) => (
                <ToggleGroupItem
                  key={day}
                  value={day}
                  aria-label={t(`weekdaysFull.${day}`)}
                  className={cn("h-(--control-h)", isMobile && "flex-1")}
                >
                  {isMobile
                    ? t(`weekdaysLetter.${day}`)
                    : t(`weekdaysShort.${day}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Reveal>
        </div>
        {daysError ? (
          <p role="alert" className="text-sm text-destructive">
            {tw("daysRequired")}
          </p>
        ) : null}
      </SubPanel>

      <SubPanel
        icon={Clock3Icon}
        title={tw("times")}
        description={tw("timesDescription")}
        compact={isMobile}
        aside={
          <span className="text-[13px] text-muted-foreground tabular-nums">
            {times.length
              ? tw("timesCount", { count: times.length })
              : tw("timesUpTo", { max })}
          </span>
        }
      >
        <TimesPicker
          id={`${idPrefix}-times`}
          value={draft.times}
          max={max}
          invalid={timesError}
          onChange={(next) => onChange({ times: next })}
        />
        {timesError ? (
          <p role="alert" className="text-sm text-destructive">
            {tw("timesRequired")}
          </p>
        ) : null}
      </SubPanel>

      <SubPanel
        icon={BellIcon}
        title={t("builder.reminders.title")}
        titleId={remindersLabelId}
        description={
          locationName === null
            ? t("builder.reminders.description")
            : t("builder.reminders.descriptionAt", { location: locationName })
        }
        compact={isMobile}
        aside={
          <span className="text-[13px] text-muted-foreground tabular-nums">
            {t("builder.reminders.upTo", { max: CHECK_MAX_REMINDERS })}
          </span>
        }
      >
        <RemindersPicker
          labelledBy={remindersLabelId}
          value={draft.reminders}
          onChange={(next) => onChange({ reminders: next })}
        />
      </SubPanel>
    </div>
  );
}
