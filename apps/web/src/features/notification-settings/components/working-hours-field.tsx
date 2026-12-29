"use client";

import {
  CHECK_SCHEDULE_ALL_WEEKDAYS,
  HALF_HOURS,
  MIDNIGHT,
  type CheckScheduleWeekday,
  type WorkingHours,
} from "@haccp/shared";
import { useTranslations } from "next-intl";
import { Fragment, useId, useReducer, useRef } from "react";
import { SaveError } from "@/components/save-error";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useNotificationSettingsMutations } from "../hooks/use-notification-settings-mutations";
import { clockLabel } from "../lib/clock-label";
import {
  canBeNone,
  changeFrom,
  changeMode,
  changeTo,
  endTimes,
  nextChoice,
  sameHours,
  shownMode,
  startChoice,
  type HoursMode,
} from "../lib/working-hours";

const MODES: HoursMode[] = ["any", "every", "weekdays", "custom"];
const NONE = "none";

type Option<T extends string> = { value: T; label: string };

function Picker<T extends string>({
  options,
  value,
  onChange,
  className,
  ...label
}: {
  options: Option<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
}) {
  return (
    <Select
      items={options}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
    >
      <SelectTrigger
        className={cn("w-full min-w-0 tabular-nums", className)}
        {...label}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
        <SelectGroup>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

function RangeFields({
  hours,
  mode,
  day,
  fromLabel,
  toLabel,
  onChange,
  className,
}: {
  hours: WorkingHours;
  mode: HoursMode;
  day: CheckScheduleWeekday;
  fromLabel: string;
  toLabel: string;
  onChange: (hours: WorkingHours) => void;
  className?: string;
}) {
  const t = useTranslations("Settings.workingHours");
  const range = hours[day];
  const option = (time: string) => ({ value: time, label: clockLabel(time) });
  const starts = [
    ...(mode === "custom" && canBeNone(hours, day)
      ? [{ value: NONE, label: t("none") }]
      : []),
    ...HALF_HOURS.map(option),
  ];

  return (
    <div
      className={cn(
        "grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2",
        className,
      )}
    >
      <Picker
        aria-label={fromLabel}
        options={starts}
        value={range?.from ?? NONE}
        onChange={(from) =>
          onChange(changeFrom(hours, mode, day, from === NONE ? null : from))
        }
      />
      {/* Kept while hidden, so "None" is as wide as the times above it. */}
      <span className={cn("text-muted-foreground", !range && "invisible")}>
        {t("rangeSeparator")}
      </span>
      {range ? (
        <Picker
          aria-label={toLabel}
          options={endTimes(range.from).map((time) =>
            time === MIDNIGHT
              ? { value: time, label: t("midnight") }
              : option(time),
          )}
          value={range.to}
          onChange={(to) => onChange(changeTo(hours, mode, day, to))}
        />
      ) : null}
    </div>
  );
}

export function WorkingHoursField({
  hours,
  hidden,
}: {
  hours: WorkingHours | null;
  hidden: boolean;
}) {
  const t = useTranslations("Settings.workingHours");
  const tDays = useTranslations("ChecksPage.schedule");
  const field = useRef<HTMLDivElement>(null);
  const { update } = useNotificationSettingsMutations(field);
  const [choice, dispatch] = useReducer(nextChoice, hours, startChoice);
  const titleId = useId();
  const descriptionId = useId();

  if (!sameHours(choice.hours, hours)) {
    dispatch({ type: "hours", hours });
  }
  const mode = shownMode(hours, choice);

  if (hidden) {
    return null;
  }

  const isCustom = mode === "custom";
  const save = (next: WorkingHours | null, custom = isCustom) => {
    const sends = !sameHours(next, hours);
    dispatch({ type: "change", custom, sends, saving: update.isPending });

    if (sends) {
      update.mutate(
        { workingHours: next },
        { onError: () => dispatch({ type: "failed" }) },
      );
    } else if (update.isError) {
      // Nothing is sent, so the last failure no longer applies.
      update.reset();
    }
  };

  return (
    <div
      ref={field}
      role="group"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      className="py-4"
    >
      <p id={titleId} className="font-medium">
        {t("title")}
      </p>
      <p id={descriptionId} className="text-muted-foreground">
        {t("description")}
      </p>

      <div className="mt-3 flex flex-col gap-2 md:flex-row md:items-center">
        <Picker
          aria-labelledby={titleId}
          className="md:w-43 md:shrink-0"
          options={MODES.map((value) => ({ value, label: t(value) }))}
          value={mode}
          onChange={(next) => save(changeMode(hours, next), next === "custom")}
        />
        {hours && (mode === "every" || mode === "weekdays") ? (
          <RangeFields
            hours={hours}
            mode={mode}
            day="monday"
            fromLabel={t("startLabel")}
            toLabel={t("endLabel")}
            onChange={(next) => save(next)}
            className="md:flex-1"
          />
        ) : null}
      </div>

      {mode === "weekdays" ? (
        <p className="mt-2 text-muted-foreground">{t("weekendNote")}</p>
      ) : null}

      {hours && mode === "custom" ? (
        <div className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 md:gap-x-4">
          {CHECK_SCHEDULE_ALL_WEEKDAYS.map((day) => {
            const name = tDays(`weekdaysFull.${day}`);

            return (
              <Fragment key={day}>
                <span aria-hidden>
                  <span className="md:hidden">
                    {tDays(`weekdaysShort.${day}`)}
                  </span>
                  <span className="max-md:hidden">{name}</span>
                </span>
                <RangeFields
                  hours={hours}
                  mode={mode}
                  day={day}
                  fromLabel={t("dayFrom", { day: name })}
                  toLabel={t("dayTo", { day: name })}
                  onChange={(next) => save(next)}
                />
              </Fragment>
            );
          })}
        </div>
      ) : null}

      <SaveError error={update.error} />
    </div>
  );
}
