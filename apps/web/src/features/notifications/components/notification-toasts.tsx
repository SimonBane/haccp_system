"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useEffectEvent, useRef } from "react";
import type { NotificationResponse } from "@haccp/shared";
import { toast } from "sonner";
import { useTenant } from "@/features/tenant/tenant-provider";
import { useIsMobile } from "@/hooks/use-mobile";
import { useNotifications } from "../hooks/use-notifications";
import { useOpenNotification } from "../hooks/use-open-notification";
import { announcement, newArrivals } from "../lib/announcement";
import {
  notificationLocationName,
  visibleNotifications,
  withLocation,
} from "../lib/notification-view";
import { useNotificationPanel } from "./notification-panel-provider";
import { usePushDevice } from "./push-device-provider";

export function NotificationToasts() {
  const t = useTranslations("Notifications");
  const locale = useLocale();
  const isMobile = useIsMobile();
  const { organization, locations } = useTenant();
  const { items, isPending, isError } = useNotifications();
  const { open: isListOpen } = useNotificationPanel();
  const openNotification = useOpenNotification();
  const { pushOn } = usePushDevice();
  const previousNewestId = useRef<string | null>(undefined);
  const shownId = useRef<string>(undefined);
  const isLoaded = !isPending && !isError;

  const hideShown = () => {
    // Without an id, dismiss would take every toast in the app with it.
    if (shownId.current) {
      toast.dismiss(shownId.current);
      shownId.current = undefined;
    }
  };

  const announce = useEffectEvent((arrivals: NotificationResponse[]) => {
    const [newest] = visibleNotifications(arrivals, locale);
    const how = announcement({
      isMobile,
      pushOn,
      pageVisible: document.visibilityState === "visible",
    });
    if (!newest || isListOpen || how === "none") {
      return;
    }

    hideShown();
    const { notification, title, body } = newest;
    shownId.current = notification.id;
    toast(title, {
      id: notification.id,
      description: withLocation(
        body,
        notificationLocationName(
          organization,
          locations,
          notification.locationId,
        ),
      ),
      classNames: { description: "line-clamp-2" },
      action: {
        label: t("open"),
        onClick: () => openNotification(notification),
      },
    });
  });

  useEffect(() => {
    if (!isLoaded) {
      previousNewestId.current = undefined;
      return;
    }
    const arrivals = newArrivals(previousNewestId.current, items);
    previousNewestId.current = items[0]?.id ?? null;
    announce(arrivals);
  }, [isLoaded, items]);

  const dismissShown = useEffectEvent(hideShown);

  useEffect(() => {
    if (isListOpen) {
      dismissShown();
    }
  }, [isListOpen]);

  // Toasts live outside the shell, so this one would outlast signing out.
  useEffect(() => () => dismissShown(), []);

  return null;
}
