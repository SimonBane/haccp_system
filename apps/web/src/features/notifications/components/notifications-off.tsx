"use client";

import { BellOffIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { useSettings } from "@/features/settings/settings-provider";
import { useNotificationPanel } from "./notification-panel-provider";

export function NotificationsOff() {
  const t = useTranslations("NotificationMenu");
  const tPush = useTranslations("Notifications.push");
  const { setOpen } = useNotificationPanel();
  const { openSettings } = useSettings();

  return (
    <Empty className="py-10">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <BellOffIcon aria-hidden />
        </EmptyMedia>
        <EmptyTitle className="text-base">{t("isOff")}</EmptyTitle>
      </EmptyHeader>
      <EmptyContent>
        <Button
          type="button"
          className="h-(--control-h)"
          onClick={() => {
            setOpen(false);
            openSettings();
          }}
        >
          {tPush("turnOn")}
        </Button>
      </EmptyContent>
    </Empty>
  );
}
