"use client";

import { BellIcon, BellOffIcon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  SHEET_SURFACE,
  SheetAppBar,
} from "@/components/ui/responsive-form-dialog";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { SidebarMenuButton, useSidebar } from "@/components/ui/sidebar";
import { useNotificationSettings } from "@/features/notification-settings/hooks/use-notification-settings";
import { usePauseText } from "@/features/notification-settings/hooks/use-pause";
import { cn } from "@/lib/utils";
import { useNotifications } from "../hooks/use-notifications";
import { bellLabelValues, unreadBadge } from "../lib/notification-view";
import { MarkAllReadButton, NotificationList } from "./notification-list";
import { useNotificationPanel } from "./notification-panel-provider";
import { NotificationsOff } from "./notifications-off";
import { PushRow } from "./push-row";

function useBell() {
  const t = useTranslations("Notifications");
  const tMenu = useTranslations("NotificationMenu");
  const { unreadCount } = useNotifications();
  const { settings } = useNotificationSettings();
  const off = settings?.enabled === false;
  // Off hides the list, so a count would point at nothing.
  const badge = off ? null : unreadBadge(unreadCount);
  const paused = usePauseText();
  const silenced = off ? tMenu("off") : paused;
  const name = badge
    ? t("bellLabel", bellLabelValues(unreadCount))
    : t("title");

  return {
    badge,
    off,
    paused,
    Icon: silenced ? BellOffIcon : BellIcon,
    label: silenced ? `${name}, ${silenced}` : name,
  };
}

function PausedLine({
  text,
  className,
}: {
  text: string | null;
  className?: string;
}) {
  return text ? (
    <p
      className={cn(
        "flex-none px-4 py-2 text-sm text-muted-foreground tabular-nums",
        className,
      )}
    >
      {text}
    </p>
  ) : null;
}

export function SidebarNotificationBell() {
  const t = useTranslations("Notifications");
  const { isMobile } = useSidebar();
  const { open, setOpen } = useNotificationPanel();
  const { badge, off, paused, Icon, label } = useBell();

  if (isMobile) {
    return null;
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <SidebarMenuButton
            aria-label={label}
            className="cursor-pointer data-popup-open:bg-sidebar-accent"
          />
        }
      >
        <Icon />
        <span className="min-w-0 flex-1 truncate">{t("title")}</span>
        {badge ? <Badge className="tabular-nums">{badge}</Badge> : null}
      </PopoverTrigger>
      <PopoverContent
        side="right"
        align="end"
        sideOffset={8}
        className="max-h-[min(32rem,var(--available-height))] w-96 gap-0 overflow-hidden p-0"
      >
        {off ? (
          <>
            <PopoverTitle className="sr-only">{t("title")}</PopoverTitle>
            <NotificationsOff />
          </>
        ) : (
          <>
            <div className="flex h-12 flex-none items-center justify-between gap-2 border-b pr-2 pl-4">
              <PopoverTitle className="font-semibold">
                {t("title")}
              </PopoverTitle>
              <MarkAllReadButton />
            </div>
            <PausedLine text={paused} className="border-b" />
            <div className="min-h-0 flex-1 overflow-y-auto">
              <NotificationList />
            </div>
            <PushRow />
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

export function TopBarNotificationBell() {
  const t = useTranslations("Notifications");
  const { open, setOpen } = useNotificationPanel();
  const { badge, off, paused, Icon, label } = useBell();

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-lg"
            className="relative size-11 shrink-0"
            aria-label={label}
          />
        }
      >
        <Icon className="size-5" />
        {badge ? (
          <Badge className="absolute top-0.5 left-4.5 h-4 min-w-4 px-0.5 text-[10px] tabular-nums">
            {badge}
          </Badge>
        ) : null}
      </SheetTrigger>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        className={cn("gap-0 p-0", SHEET_SURFACE)}
      >
        <SheetAppBar
          icon={<XIcon className="size-5" />}
          label={t("close")}
          onPress={() => setOpen(false)}
          title={t("title")}
        />
        {off ? (
          <NotificationsOff />
        ) : (
          <>
            <PausedLine text={paused} />
            <MarkAllReadButton className="mr-2 h-11 self-end" />
            <div className="min-h-0 flex-1 overflow-y-auto border-t last:pb-[env(safe-area-inset-bottom)]">
              <NotificationList />
            </div>
            <PushRow />
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
