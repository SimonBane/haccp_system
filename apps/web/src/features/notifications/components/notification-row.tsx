"use client";

import { useFormatter, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  relativeTimeNow,
  type VisibleNotification,
} from "../lib/notification-view";

export function NotificationRow({
  item: { notification, title, body },
  locationName,
  now,
  onOpen,
}: {
  item: VisibleNotification;
  locationName: string | null;
  now: Temporal.Instant;
  onOpen: () => void;
}) {
  const t = useTranslations("Notifications");
  const format = useFormatter();
  const createdAt = Temporal.Instant.from(notification.createdAt);
  const isUnread = notification.readAt === null;

  return (
    <Button
      type="button"
      variant="ghost"
      onClick={onOpen}
      // Button wraps its children in a span; it is the row's real layout box.
      className="h-auto min-h-14 w-full justify-start rounded-none px-4 py-2.5 text-left font-normal whitespace-normal focus-visible:bg-muted focus-visible:ring-inset [&>span]:w-full [&>span]:items-start [&>span]:gap-2.5"
    >
      <span className="flex h-5 w-2 flex-none items-center">
        {isUnread ? (
          <>
            <span
              aria-hidden
              className="size-2 rounded-full bg-sidebar-primary"
            />
            <span className="sr-only">{t("unread")}</span>
          </>
        ) : null}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={cn("line-clamp-2", isUnread && "font-semibold")}>
          {title}
        </span>
        <span className="truncate text-sm">{body}</span>
        <span className="flex text-xs text-muted-foreground">
          {locationName ? (
            <>
              <span className="truncate">{locationName}</span>
              <span className="flex-none whitespace-pre"> · </span>
            </>
          ) : null}
          <span className="flex-none">
            {format.relativeTime(
              createdAt.epochMilliseconds,
              relativeTimeNow(createdAt, now).epochMilliseconds,
            )}
          </span>
        </span>
      </span>
    </Button>
  );
}
