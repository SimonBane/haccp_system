"use client";

import { PanelLeftIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useShellSlotRef } from "@/components/layout/shell-slots";
import { Button } from "@/components/ui/button";
import { useSidebar } from "@/components/ui/sidebar";
import { TopBarNotificationBell } from "@/features/notifications/components/notification-bell";
import { useIsMobile } from "@/hooks/use-mobile";

export function MobileTopBar() {
  const t = useTranslations("Sidebar");
  const isMobile = useIsMobile();
  const { toggleSidebar } = useSidebar();
  const leadRef = useShellSlotRef("lead");
  const titleRef = useShellSlotRef("title");
  const centerRef = useShellSlotRef("center");
  const actionsRef = useShellSlotRef("actions");

  if (!isMobile) {
    // The server can't tell a phone: this keeps the bar's place until the browser can.
    return <div className="h-[calc(3.5rem+1px)] shrink-0 border-b md:hidden" />;
  }

  return (
    <header className="sticky top-0 z-30 shrink-0 border-b bg-background md:hidden">
      <div className="flex h-14 items-center gap-1 px-2">
        <Button
          variant="outline"
          size="icon-lg"
          className="size-11 shrink-0 border-sidebar-border bg-transparent text-foreground shadow-none hover:bg-transparent"
          aria-label={t("openNav")}
          onClick={toggleSidebar}
        >
          <PanelLeftIcon className="size-5" />
        </Button>

        <div className="flex min-w-0 flex-1 items-center justify-center gap-1.5">
          <div
            ref={leadRef}
            className="flex shrink-0 items-center empty:hidden"
          />
          <div
            ref={titleRef}
            className="min-w-0 truncate text-center text-base font-semibold tracking-tight"
          />
          <div ref={centerRef} className="flex shrink-0 items-center gap-1.5" />
        </div>

        <TopBarNotificationBell />
        <div
          ref={actionsRef}
          className="flex shrink-0 items-center justify-end gap-1 empty:hidden"
        />
      </div>
    </header>
  );
}
