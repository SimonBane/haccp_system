"use client";

import type { PauseNotifications } from "@haccp/shared";
import { BellIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useLayoutEffect, useRef, type ReactNode } from "react";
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
import { getApiErrorPresentation } from "@/lib/api/error-presentation";
import { useNotificationSettings } from "../hooks/use-notification-settings";
import { useNotificationSettingsMutations } from "../hooks/use-notification-settings-mutations";
import {
  notificationMenuState,
  pausedUntil,
  type NotificationMenuState,
} from "../lib/notification-menu";
import { useCustomPause } from "./custom-pause-provider";
import { SaveError } from "./save-error";

/** The items are swapped when the state changes, so focus moves to the first new one. */
function StateContent({
  kind,
  children,
}: {
  kind: NotificationMenuState["kind"];
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const shown = useRef(kind);

  useLayoutEffect(() => {
    if (shown.current === kind) return;
    shown.current = kind;
    const popup = ref.current?.parentElement;
    const focused = document.activeElement;
    // A removed item leaves focus on the body.
    if (!popup || (focused !== document.body && !popup.contains(focused))) {
      return;
    }
    // A frame later the menu has indexed the new items.
    const frame = requestAnimationFrame(() =>
      popup.querySelector<HTMLElement>('[role="menuitem"]')?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [kind]);

  return <div ref={ref}>{children}</div>;
}

function TwoLineItem({
  title,
  line,
  ...props
}: {
  title: string;
  line: string;
  closeOnClick?: boolean;
  disabled?: boolean;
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
  // Held here, not in the items: a failure must outlast the items it swapped out.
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
  const busy = pause.isPending || resume.isPending;

  const status =
    state.kind === "paused"
      ? t("paused")
      : state.kind === "off" || state.kind === "blocked"
        ? t("off")
        : null;

  function startPause(choice: PauseNotifications) {
    resume.reset();
    pause.mutate(choice);
  }

  function endPause() {
    pause.reset();
    resume.mutate();
  }

  function open(popup: () => void) {
    onNavigate?.();
    popup();
  }

  function items() {
    switch (state.kind) {
      case "loading":
        return <Skeleton className="m-2 h-4" />;
      case "failed":
        return (
          <>
            <p role="alert" className="px-2 py-1.5 text-sm text-destructive">
              {getApiErrorPresentation(error, tErrors).message}
            </p>
            <DropdownMenuItem closeOnClick={false} onClick={retry}>
              {tErrors("retry")}
            </DropdownMenuItem>
          </>
        );
      case "off":
      case "blocked":
        return (
          <TwoLineItem
            title={t("isOff")}
            line={t(state.kind === "off" ? "turnOnInSettings" : "blocked")}
            onClick={() => open(openSettings)}
          />
        );
      case "paused": {
        const until = pausedUntil(state.until, { now, timeZone, locale });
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
            closeOnClick={false}
            disabled={busy}
            onClick={endPause}
          />
        );
      }
      case "on":
        return (
          <>
            <DropdownMenuGroup>
              <DropdownMenuLabel>{t("pauseLabel")}</DropdownMenuLabel>
              <DropdownMenuItem
                closeOnClick={false}
                disabled={busy}
                onClick={() => startPause({ until: "hour" })}
              >
                {t("hour")}
              </DropdownMenuItem>
              <DropdownMenuItem
                closeOnClick={false}
                disabled={busy}
                onClick={() => startPause({ until: "tomorrow" })}
              >
                {t("tomorrow")}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={busy}
                onClick={() => open(openCustomPause)}
              >
                {t("custom")}
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={busy}
              onClick={() => open(openSettings)}
            >
              {t(state.hasHours ? "editHours" : "setHours")}
            </DropdownMenuItem>
          </>
        );
    }
  }

  const failure = resume.error ?? pause.error;

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger className="min-h-(--control-h) md:min-h-8">
        <BellIcon />
        <span className="flex-1">{t("title")}</span>
        {status ? (
          <span className="text-muted-foreground">{status}</span>
        ) : null}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-max max-w-72 min-w-56">
        <StateContent kind={state.kind}>
          {items()}
          {failure ? (
            <div className="px-2 pb-1.5 text-sm">
              <SaveError error={failure} />
            </div>
          ) : null}
        </StateContent>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
