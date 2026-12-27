"use client";

import { useLocale, useTranslations } from "next-intl";
import { useOrgTimeZone } from "@/features/tenant/use-org-timezone";
import { useNow } from "@/hooks/use-now";
import { notificationMenuState, pausedUntil } from "../lib/notification-menu";
import { useNotificationSettings } from "./use-notification-settings";

export function usePausedUntilText() {
  const t = useTranslations("NotificationMenu.pausedUntil");
  const locale = useLocale();
  const timeZone = useOrgTimeZone();

  return (end: Temporal.Instant, now: Temporal.Instant) => {
    const until = pausedUntil(end, { now, timeZone, locale });
    return until.day === "later"
      ? t("later", { date: until.date, time: until.time })
      : t(until.day, { time: until.time });
  };
}

/** "Paused until …", or null when nothing is paused. */
export function usePauseText(): string | null {
  const { settings, isError } = useNotificationSettings();
  const now = useNow(10_000);
  const text = usePausedUntilText();
  // A pause covers every device, so one that is blocked here still shows it.
  const state = notificationMenuState({
    settings,
    isError,
    blocked: false,
    now,
  });

  return state.kind === "paused" ? text(state.until, now) : null;
}
