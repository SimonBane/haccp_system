"use client";

import type { PauseNotifications } from "@haccp/shared";
import { BellIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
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
  nextFailure,
  notificationMenuState,
  pausedUntil,
  type MenuFailure,
  type NotificationMenuState,
} from "../lib/notification-menu";
import { useCustomPause } from "./custom-pause-provider";
import { MissedSaveError, SaveError } from "./save-error";

const DOUBLE_CLICK_MS = 500;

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
  const content = useRef<HTMLDivElement>(null);
  const { pause, resume } = useNotificationSettingsMutations(content);
  const { openSettings } = useSettings();
  const { openCustomPause } = useCustomPause();
  const now = useNow(10_000);
  const state = notificationMenuState({
    settings,
    isError,
    blocked: rowState === "blocked",
    now,
  });
  // Other items in their place would catch the second click of a double click.
  const [held, setHeld] = useState<NotificationMenuState | null>(null);
  useEffect(() => {
    if (!held) return;
    const timer = window.setTimeout(() => setHeld(null), DOUBLE_CLICK_MS);
    return () => window.clearTimeout(timer);
  }, [held]);
  const view = held ?? state;
  const busy = held !== null || pause.isPending || resume.isPending;

  const latest = resume.error ?? pause.error;
  const [failure, setFailure] = useState<MenuFailure>({
    error: null,
    kind: state.kind,
    shown: null,
  });
  const nowTold = nextFailure(failure, latest, state.kind);
  if (nowTold !== failure) setFailure(nowTold);

  const status =
    state.kind === "paused"
      ? t("paused")
      : state.kind === "off" || state.kind === "blocked"
        ? t("off")
        : null;

  function startPause(choice: PauseNotifications) {
    setHeld(state);
    resume.reset();
    pause.mutate(choice);
  }

  function endPause() {
    setHeld(state);
    pause.reset();
    resume.mutate();
  }

  function open(popup: () => void) {
    onNavigate?.();
    popup();
  }

  function items() {
    switch (view.kind) {
      case "loading":
        // An enabled item: a menu reads only items, and skips disabled ones on opening.
        return (
          <DropdownMenuItem closeOnClick={false}>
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
            line={t(view.kind === "off" ? "turnOnInSettings" : "blocked")}
            onClick={() => open(openSettings)}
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
              {t(view.hasHours ? "editHours" : "setHours")}
            </DropdownMenuItem>
          </>
        );
    }
  }

  return (
    <DropdownMenuSub
      onOpenChange={(open) => {
        // Closing the submenu dismisses what it showed.
        if (!open && latest) {
          pause.reset();
          resume.reset();
        }
      }}
    >
      <DropdownMenuSubTrigger>
        <BellIcon />
        <span className="flex-1">{t("title")}</span>
        {status ? (
          <span className="text-muted-foreground">{status}</span>
        ) : null}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent ref={content} className="w-max max-w-72 min-w-56">
        <StateContent kind={view.kind}>
          {items()}
          {nowTold.shown ? (
            <div className="px-2 pb-1.5 text-sm">
              <SaveError error={nowTold.shown} />
            </div>
          ) : null}
          <MissedSaveError popup={content} className="px-2 pb-1.5 text-sm" />
        </StateContent>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
