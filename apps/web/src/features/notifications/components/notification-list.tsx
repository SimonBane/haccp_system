"use client";

import { useLocale, useTranslations } from "next-intl";
import { ApiQueryError } from "@/components/api-query-error";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useTenant } from "@/features/tenant/tenant-provider";
import { useNow } from "@/hooks/use-now";
import { cn } from "@/lib/utils";
import { useNotificationMutations } from "../hooks/use-notification-mutations";
import { useNotifications } from "../hooks/use-notifications";
import { useOpenNotification } from "../hooks/use-open-notification";
import {
  listView,
  notificationLocationName,
  visibleNotifications,
} from "../lib/notification-view";
import { NotificationRow } from "./notification-row";

export function MarkAllReadButton({ className }: { className?: string }) {
  const t = useTranslations("Notifications");
  const { items, unreadCount } = useNotifications();
  const { markAllRead } = useNotificationMutations();
  // Also one this version can't show, or it would keep the count up forever.
  const newest = items[0];

  if (unreadCount === 0 || !newest) {
    return null;
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={cn("font-normal text-muted-foreground", className)}
      onClick={() => markAllRead(newest.id)}
    >
      {t("markAllRead")}
    </Button>
  );
}

export function NotificationList() {
  const t = useTranslations("Notifications");
  const locale = useLocale();
  const now = useNow();
  const { organization, locations } = useTenant();
  const openNotification = useOpenNotification();
  const {
    items,
    hasMore,
    showMore,
    isLoadingMore,
    isPending,
    isError,
    error,
    retry,
  } = useNotifications();
  const rows = visibleNotifications(items, locale);

  switch (listView({ isPending, isError, rowCount: rows.length, hasMore })) {
    case "loading":
      return (
        <div className="flex flex-col gap-2 p-4" aria-busy="true">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      );
    case "error":
      return (
        <div className="p-4 [&_[data-slot=button]]:h-(--control-h)">
          <ApiQueryError error={error} onRetry={retry} />
        </div>
      );
    case "empty":
      return (
        <Empty className="py-10">
          <EmptyDescription>{t("empty")}</EmptyDescription>
        </Empty>
      );
    case "rows":
      return (
        <>
          <ul className="flex flex-col divide-y">
            {rows.map((row) => (
              <li key={row.notification.id}>
                <NotificationRow
                  item={row}
                  locationName={notificationLocationName(
                    organization,
                    locations,
                    row.notification.locationId,
                  )}
                  now={now}
                  onOpen={() => openNotification(row.notification)}
                />
              </li>
            ))}
          </ul>
          {hasMore ? (
            <div className="p-3">
              <Button
                type="button"
                variant="outline"
                className="h-(--control-h) w-full"
                disabled={isLoadingMore}
                onClick={showMore}
              >
                {t("showMore")}
              </Button>
            </div>
          ) : null}
        </>
      );
  }
}
