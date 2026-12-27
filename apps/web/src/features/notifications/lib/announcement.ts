import type { NotificationResponse } from "@haccp/shared";

export function newArrivals(
  previousNewestId: string | null | undefined,
  items: NotificationResponse[],
): NotificationResponse[] {
  // null is an inbox seen empty; undefined is not loaded yet and, like a gone id, is not found.
  const seenFrom =
    previousNewestId === null
      ? items.length
      : items.findIndex((item) => item.id === previousNewestId);

  // Not found: rather announce nothing than everything.
  if (seenFrom === -1) {
    return [];
  }

  return items.slice(0, seenFrom).filter((item) => item.readAt === null);
}

export function announcement({
  isMobile,
  pushOn,
  pageVisible,
  quiet,
}: {
  isMobile: boolean;
  pushOn: boolean;
  pageVisible: boolean;
  /** By the person's notification settings. */
  quiet: boolean;
}): "toast" | "none" {
  // Phones hide toasts, and with push on the system notification already shows.
  return quiet || isMobile || pushOn || !pageVisible ? "none" : "toast";
}
