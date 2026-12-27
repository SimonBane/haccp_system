"use client";

import { BellIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { usePushDevice } from "@/features/notifications/components/push-device-provider";
import { useSettings } from "@/features/settings/settings-provider";
import { useOrgTimeZone } from "@/features/tenant/use-org-timezone";
import { useNow } from "@/hooks/use-now";
import { useNotificationSettings } from "../hooks/use-notification-settings";
import { useNotificationSettingsMutations } from "../hooks/use-notification-settings-mutations";
import {
  notificationMenuState,
  pausedUntil,
  type NotificationMenuState,
} from "../lib/notification-menu";
import { useCustomPause } from "./custom-pause-provider";
import { MissedSaveError, SaveError } from "./save-error";

function TwoLineItem({
  title,
  line,
  ...props
}: {
  title: string;
  line: string;
  onClick: () => void;
}) {
  return (
    <DropdownMenuItem
      className="flex-col items-start gap-0 md:py-1.5"
      {...props}
    >
      <span>{title}</span>
      <span className="text-muted-foreground tabular-nums">{line}</span>
    </DropdownMenuItem>
  );
}

export function NotificationsSubmenu({
  onNavigate,
}: {
  onNavigate?: () => void;
}) {
  const t = useTranslations("NotificationMenu");
  const tErrors = useTranslations("ApiErrors");
  const locale = useLocale();
  const timeZone = useOrgTimeZone();
  const { settings, isError, error, retry } = useNotificationSettings();
  const { rowState } = usePushDevice();
  const content = useRef<HTMLDivElement>(null);
  // No element: a click closes the menu, so a failed change must always be told elsewhere.
  const { pause, resume } = useNotificationSettingsMutations();
  const { openSettings } = useSettings();
  const { openCustomPause } = useCustomPause();
  const now = useNow(10_000);
  const state = notificationMenuState({
    settings,
    isError,
    blocked: rowState === "blocked",
    now,
  });
  // The click's own change would otherwise swap the items while the menu fades out.
  const [clicked, setClicked] = useState<NotificationMenuState | null>(null);
  const view = clicked ?? state;

  const status =
    view.kind === "paused"
      ? t("paused")
      : view.kind === "off" || view.kind === "blocked"
        ? t("off")
        : view.kind === "on"
          ? t("on")
          : null;

  const act = (action: () => void) => () => {
    setClicked(state);
    action();
  };
  const open = (popup: () => void) =>
    act(() => {
      onNavigate?.();
      popup();
    });

  function items() {
    switch (view.kind) {
      case "loading":
        // An enabled item: a menu reads only items, and skips disabled ones on opening.
        return (
          <DropdownMenuItem>
            <Skeleton aria-hidden className="h-4 w-full bg-foreground/10" />
            <span className="sr-only">{t("loading")}</span>
          </DropdownMenuItem>
        );
      case "failed":
        return (
          <>
            <div className="px-2 pb-1.5 text-sm">
              <SaveError error={error} />
            </div>
            <DropdownMenuItem onClick={act(retry)}>
              {tErrors("retry")}
            </DropdownMenuItem>
          </>
        );
      case "off":
      case "blocked":
        return (
          <TwoLineItem
            title={t("isOff")}
            line={t(view.kind === "off" ? "turnOnInSettings" : "blocked")}
            onClick={open(openSettings)}
          />
        );
      case "paused": {
        const until = pausedUntil(view.until, { now, timeZone, locale });
        return (
          <TwoLineItem
            title={t("resume")}
            line={
              until.day === "later"
                ? t("pausedUntil.later", {
                    date: until.date,
                    time: until.time,
                  })
                : t(`pausedUntil.${until.day}`, { time: until.time })
            }
            onClick={act(() => resume.mutate())}
          />
        );
      }
      case "on":
        return (
          <>
            <DropdownMenuGroup>
              <DropdownMenuLabel>{t("pauseLabel")}</DropdownMenuLabel>
              <DropdownMenuItem
                onClick={act(() => pause.mutate({ until: "hour" }))}
              >
                {t("hour")}
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={act(() => pause.mutate({ until: "tomorrow" }))}
              >
                {t("tomorrow")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={open(openCustomPause)}>
                {t("custom")}
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={open(openSettings)}>
              {t(view.hasHours ? "editHours" : "setHours")}
            </DropdownMenuItem>
          </>
        );
    }
  }

  return (
    <DropdownMenuSub onOpenChange={(next) => next && setClicked(null)}>
      <DropdownMenuSubTrigger>
        <BellIcon />
        <span className="flex-1">{t("title")}</span>
        {status ? (
          <span className="text-xs text-muted-foreground">{status}</span>
        ) : null}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent ref={content} className="w-max max-w-72 min-w-56">
        {items()}
        <MissedSaveError popup={content} className="px-2 pb-1.5 text-sm" />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
