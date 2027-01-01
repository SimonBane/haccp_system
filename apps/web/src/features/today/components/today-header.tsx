"use client";

import { zonedTimeString } from "@haccp/shared";
import { PlusIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { pageWidthVariants } from "@/components/layout/page-container";
import {
  MobileHeaderActions,
  MobileHeaderLead,
  MobileHeaderTitle,
} from "@/components/layout/shell-slots";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { formatShortDate } from "../lib/format";
import type { Progress } from "../lib/progress";
import { DayPicker, DayStepButton, useDayLabel } from "./day-picker";
import { ProgressRingButton, ProgressSummary } from "./today-progress";

type Props = {
  date: string;
  todayDate: string;
  now: Temporal.Instant;
  timeZone: string;
  progress: Progress;
  onDateChange: (date: string) => void;
  /** Absent when there is nothing to log on this day. */
  onLogEntry?: () => void;
};

/** Too narrow for one row, e.g. a tablet with the sidebar open: progress drops below. */
export const TODAY_HEADER_GRID_CLASS = cn(
  pageWidthVariants({ width: "wide" }),
  "grid grid-cols-[1fr_auto_1fr] items-center gap-6 @max-[60rem]/today-header:grid-cols-[1fr_auto] @max-[60rem]/today-header:gap-y-2",
);

/** The day is the heading, progress sits in the middle, the action on the right. */
export function TodayHeader({
  date,
  todayDate,
  now,
  timeZone,
  progress,
  onDateChange,
  onLogEntry,
}: Props) {
  const t = useTranslations("TodayPage");
  const tNav = useTranslations("TodayPage.dateNavigation");
  const locale = useLocale();
  const isMobile = useIsMobile();
  const label = useDayLabel(date, todayDate);
  const time = date === todayDate ? zonedTimeString(now, timeZone) : null;
  const heading = <h1 className="sr-only">{label}</h1>;
  const timeLabel = time ? (
    <span className="whitespace-nowrap tabular-nums">{time}</span>
  ) : null;

  const logButton = onLogEntry ? (
    isMobile ? (
      <Button
        variant="outline"
        size="icon"
        aria-label={t("logEntry.button")}
        onClick={onLogEntry}
        data-testid="log-entry"
      >
        <PlusIcon />
      </Button>
    ) : (
      <Button
        variant="outline"
        size="sm"
        onClick={onLogEntry}
        data-testid="log-entry"
      >
        <PlusIcon data-icon="inline-start" />
        {t("logEntry.button")}
      </Button>
    )
  ) : null;

  if (isMobile) {
    return (
      <>
        {heading}
        <MobileHeaderLead>
          <ProgressRingButton progress={progress} />
        </MobileHeaderLead>
        <MobileHeaderTitle>
          <DayPicker
            date={date}
            todayDate={todayDate}
            onChange={onDateChange}
            align="center"
            label={formatShortDate(date, locale)}
            className="h-9 max-w-full text-base font-semibold tracking-tight"
            suffix={timeLabel}
          />
        </MobileHeaderTitle>
        <MobileHeaderActions>{logButton}</MobileHeaderActions>
      </>
    );
  }

  return (
    <header className="@container/today-header border-b py-3 max-md:hidden">
      {heading}
      <div className={TODAY_HEADER_GRID_CLASS}>
        <div
          role="group"
          aria-label={tNav("ariaLabel")}
          className="-ml-1.5 flex min-w-0 items-center"
        >
          <DayStepButton
            direction="previous"
            date={date}
            onChange={onDateChange}
            className="w-6"
          />
          <DayPicker
            date={date}
            todayDate={todayDate}
            onChange={onDateChange}
            className="h-8 shrink px-1 text-lg font-semibold tracking-tight"
            suffix={timeLabel}
          />
          <DayStepButton
            direction="next"
            date={date}
            onChange={onDateChange}
            className="w-6"
          />
        </div>
        <ProgressSummary progress={progress} />
        <div className="justify-self-end">{logButton}</div>
      </div>
    </header>
  );
}
