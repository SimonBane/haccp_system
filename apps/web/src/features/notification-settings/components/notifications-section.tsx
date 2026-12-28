"use client";

import { useTranslations } from "next-intl";
import { useId, useRef } from "react";
import { ApiQueryError } from "@/components/api-query-error";
import { SaveError } from "@/components/save-error";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { usePushDevice } from "@/features/notifications/components/push-device-provider";
import { PUSH_ROW_TEXT } from "@/features/notifications/components/push-row";
import { cn } from "@/lib/utils";
import { useNotificationSettings } from "../hooks/use-notification-settings";
import { useNotificationSettingsMutations } from "../hooks/use-notification-settings-mutations";
import { MissedSaveError } from "./save-error";
import { WorkingHoursField } from "./working-hours-field";

function EnabledRow({ enabled }: { enabled: boolean }) {
  const t = useTranslations("Settings.notifications");
  const row = useRef<HTMLDivElement>(null);
  const { update } = useNotificationSettingsMutations(row);
  const titleId = useId();
  const scopeId = useId();

  return (
    <div ref={row} className="py-4">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p id={titleId} className="font-medium">
            {t("switch")}
          </p>
          <p id={scopeId} className="text-muted-foreground">
            {t("allDevices")}
          </p>
        </div>
        <Switch
          size="lg"
          // 44 px to touch, as the rest of the popup.
          className="after:-inset-y-[11px]"
          aria-labelledby={titleId}
          aria-describedby={scopeId}
          checked={enabled}
          onCheckedChange={(checked) => update.mutate({ enabled: checked })}
        />
      </div>
      <SaveError error={update.error} />
    </div>
  );
}

function DeviceRow() {
  const t = useTranslations("Settings.notifications");
  const tPush = useTranslations("Notifications.push");
  const { rowState, turnOn } = usePushDevice();

  if (rowState === "hidden") {
    return null;
  }

  return (
    <div className="flex items-center gap-4 py-4">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{t("thisDevice")}</p>
        <p
          className={cn(
            "text-muted-foreground",
            rowState === "blocked" && "text-warning-strong dark:text-warning",
          )}
        >
          {tPush(PUSH_ROW_TEXT[rowState])}
        </p>
      </div>
      {rowState === "turn_on" ? (
        <Button
          type="button"
          variant="outline"
          className="h-(--control-h)"
          onClick={() => void turnOn()}
        >
          {tPush("turnOn")}
        </Button>
      ) : null}
    </div>
  );
}

export function NotificationsSection() {
  const section = useRef<HTMLDivElement>(null);
  const { settings, isError, error, retry } = useNotificationSettings();

  if (!settings) {
    return isError ? (
      <div className="py-4">
        <ApiQueryError error={error} onRetry={retry} />
      </div>
    ) : (
      <div className="flex flex-col gap-3 py-4">
        <Skeleton className="h-11" />
        <Skeleton className="h-24" />
      </div>
    );
  }

  return (
    <div ref={section} className="divide-y *:first:pt-2">
      <MissedSaveError popup={section} className="pb-4" />
      <EnabledRow enabled={settings.enabled} />
      {settings.enabled ? <DeviceRow /> : null}
      {/* Stays mounted, so a picked Custom lasts as long as the popup. */}
      <WorkingHoursField
        hours={settings.workingHours}
        hidden={!settings.enabled}
      />
    </div>
  );
}
