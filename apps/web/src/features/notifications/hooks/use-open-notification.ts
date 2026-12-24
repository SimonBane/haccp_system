"use client";

import type { NotificationResponse } from "@haccp/shared";
import { startTransition, useCallback } from "react";
import { useTenant } from "@/features/tenant/tenant-provider";
import { useRouter } from "@/i18n/navigation";
import { useNotificationPanel } from "../components/notification-panel-provider";
import { notificationHref } from "../lib/notification-links";
import { useNotificationMutations } from "./use-notification-mutations";

export function useOpenNotification(): (
  notification: NotificationResponse,
) => void {
  const router = useRouter();
  const { setLocationId } = useTenant();
  const { setOpen } = useNotificationPanel();
  const { markRead } = useNotificationMutations();

  return useCallback(
    (notification) => {
      if (!notification.readAt) {
        markRead(notification.id);
      }
      setOpen(false);
      // In one transition, or the check builder sees the new location and navigates too.
      startTransition(() => {
        if (notification.locationId) {
          // Leaves the location alone when the person can't access this one.
          setLocationId(notification.locationId);
        }
        router.push(notificationHref(notification) ?? "/dashboard");
      });
    },
    [markRead, router, setLocationId, setOpen],
  );
}
