"use client";

import { useTranslations } from "next-intl";
import { useId, useRef } from "react";
import { Switch } from "@/components/ui/switch";
import { SaveError } from "@/features/notification-settings/components/save-error";
import { useNotificationSettings } from "@/features/notification-settings/hooks/use-notification-settings";
import { useNotificationSettingsMutations } from "@/features/notification-settings/hooks/use-notification-settings-mutations";
import { cn } from "@/lib/utils";

export function NotificationsOffCard() {
  const t = useTranslations("NotificationMenu");
  const tSettings = useTranslations("Settings.notifications");
  const { settings } = useNotificationSettings();
  const row = useRef<HTMLDivElement>(null);
  const { update } = useNotificationSettingsMutations(row);
  const textId = useId();
  const off = settings?.enabled === false;

  return (
    // Stays mounted, so a failed save brings the card back with its error.
    <div ref={row} tabIndex={-1} className="flex-none outline-none">
      <div
        className={cn(
          "grid transition-[grid-template-rows,visibility] duration-200 ease-out motion-reduce:transition-none",
          off ? "grid-rows-[1fr]" : "invisible grid-rows-[0fr] delay-150",
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="m-3 rounded-lg border bg-muted/50 px-4 py-3 text-sm">
            <div className="flex items-center justify-between gap-4">
              <div id={textId} className="min-w-0">
                <p className="font-medium">{t("isOff")}</p>
                <p className="text-muted-foreground">
                  {tSettings("allDevices")}
                </p>
              </div>
              <Switch
                size="lg"
                className="after:-inset-y-[11px]"
                aria-label={tSettings("switch")}
                aria-describedby={textId}
                checked={!off}
                onCheckedChange={(checked) => {
                  // The switch is about to go, and would take the focus with it.
                  row.current?.focus();
                  update.mutate({ enabled: checked });
                }}
              />
            </div>
            <SaveError error={update.error} />
          </div>
        </div>
      </div>
    </div>
  );
}
