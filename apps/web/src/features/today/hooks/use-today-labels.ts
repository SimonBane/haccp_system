"use client";

import type { TodayCheckItem } from "@haccp/shared";
import { useLocale, useTranslations } from "next-intl";
import { formatDayMonth, formatTimeOfDay, recordedDay } from "../lib/format";
import type { CheckWindow, TodayGroup } from "../lib/today-day";

/** The wording a check row and its open panel share, so the two never disagree. */
export function useTodayLabels(currentUserId: string, timeZone: string) {
  const t = useTranslations("TodayPage");
  const locale = useLocale();

  function who(user: TodayCheckItem["completedBy"]): string {
    if (!user) return "";
    if (user.id === currentUserId) return t("audit.you");
    return `${user.firstName} ${user.lastName}`.trim();
  }

  function completion(
    completedAt: string | null,
    user: TodayCheckItem["completedBy"],
  ): string {
    return [
      completedAt ? formatTimeOfDay(completedAt, locale, timeZone) : "",
      who(user),
    ]
      .filter(Boolean)
      .join(" · ");
  }

  /** As it stands in a sentence: the time, and the date unless it was today. */
  function recordedWhen(recordedAt: string, todayDate: string): string {
    const time = formatTimeOfDay(recordedAt, locale, timeZone);
    const day = recordedDay(recordedAt, todayDate, timeZone);
    return day
      ? t("clash.onAt", { date: formatDayMonth(day, locale), time })
      : t("clash.at", { time });
  }

  /** The completion window when the check has one, otherwise just its time. */
  function when(window: CheckWindow | null, scheduledTime: string): string {
    if (!window) return scheduledTime;
    if (window.opensAt && window.dueAt) {
      return t("row.window.range", { from: window.opensAt, to: window.dueAt });
    }
    return window.opensAt
      ? t("row.window.from", { time: window.opensAt })
      : t("row.window.until", { time: window.dueAt ?? "" });
  }

  function progress(group: TodayGroup): string {
    if (group.doneCount > 0) {
      return t("row.filledIn", {
        done: group.doneCount,
        total: group.checks.length,
      });
    }
    return group.checks.length > 1
      ? t("row.items", { count: group.checks.length })
      : t("row.questions", {
          count: group.form?.definition.fields.length ?? 0,
        });
  }

  return { who, completion, recordedWhen, when, progress };
}
