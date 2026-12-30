"use client";

import { useAuth } from "@clerk/nextjs";
import type { ReactNode } from "react";
import { SessionWatcher } from "@/components/auth/session-watcher";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { MobileTopBar } from "@/components/layout/mobile-top-bar";
import { ShellSlotProvider } from "@/components/layout/shell-slots";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { CustomPauseProvider } from "@/features/notification-settings/components/custom-pause-provider";
import { FirstOpenPrompt } from "@/features/notification-settings/components/first-open-prompt";
import { NotificationOpener } from "@/features/notifications/components/notification-opener";
import { NotificationPanelProvider } from "@/features/notifications/components/notification-panel-provider";
import { NotificationToasts } from "@/features/notifications/components/notification-toasts";
import { PushDeviceProvider } from "@/features/notifications/components/push-device-provider";
import { SettingsProvider } from "@/features/settings/settings-provider";
import { LocationQuerySync } from "@/features/tenant/location-query-sync";
import { TodayReloads } from "@/features/today/components/today-reloads";
import { useHydrated } from "@/hooks/use-hydrated";
import { LiveProvider } from "@/lib/live/live-provider";

function DashboardLayout({ children }: { children: ReactNode }) {
  const { userId } = useAuth();
  const hydrated = useHydrated();

  return (
    <ShellSlotProvider>
      <SessionWatcher />
      <LocationQuerySync />
      <TodayReloads />
      {/* Keyed: what was already announced belongs to one person. */}
      <NotificationToasts key={userId} />
      <NotificationOpener />
      <FirstOpenPrompt />
      <AppSidebar />
      <SidebarInset>
        <MobileTopBar />
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {/* A press or a typed reading would be lost before the page listens. */}
          <div className="contents" inert={!hydrated}>
            {children}
          </div>
        </div>
      </SidebarInset>
    </ShellSlotProvider>
  );
}

export function DashboardShell({ children }: { children: ReactNode }) {
  return (
    <LiveProvider>
      <SidebarProvider>
        <NotificationPanelProvider>
          <PushDeviceProvider>
            <SettingsProvider>
              <CustomPauseProvider>
                <DashboardLayout>{children}</DashboardLayout>
              </CustomPauseProvider>
            </SettingsProvider>
          </PushDeviceProvider>
        </NotificationPanelProvider>
      </SidebarProvider>
    </LiveProvider>
  );
}
