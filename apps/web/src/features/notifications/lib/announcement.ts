import type { NotificationResponse } from "@haccp/shared";

export function newArrivals(
  previousNewestId: string | null,
  items: NotificationResponse[],
): NotificationResponse[] {
  const seenFrom = items.findIndex((item) => item.id === previousNewestId);

  // Not found is also the first load: rather announce nothing than everything.
  if (seenFrom === -1) {
    return [];
  }

  return items.slice(0, seenFrom).filter((item) => item.readAt === null);
}

export function announcement({
  isMobile,
  pushOn,
  pageVisible,
}: {
  isMobile: boolean;
  pushOn: boolean;
  pageVisible: boolean;
}): "toast" | "none" {
  // Phones hide toasts, and with push on the system notification already shows.
  return isMobile || pushOn || !pageVisible ? "none" : "toast";
}
