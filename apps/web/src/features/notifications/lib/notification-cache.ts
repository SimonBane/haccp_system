import type { NotificationListResponse } from "@haccp/shared";
import type {
  InfiniteData,
  QueryClient,
  QueryKey,
} from "@tanstack/react-query";

export type NotificationPages = InfiniteData<
  NotificationListResponse,
  string | null
>;

export function markReadInCache(
  data: NotificationPages,
  ids: "all" | string[],
  readAt: string,
): NotificationPages {
  const newlyRead = new Set<string>();
  const pages = data.pages.map((page) => ({
    ...page,
    items: page.items.map((item) => {
      if (item.readAt || (ids !== "all" && !ids.includes(item.id))) {
        return item;
      }
      newlyRead.add(item.id);
      return { ...item, readAt };
    }),
  }));

  return {
    ...data,
    pages: pages.map((page) => ({
      ...page,
      unreadCount:
        ids === "all" ? 0 : Math.max(0, page.unreadCount - newlyRead.size),
    })),
  };
}

export async function patchReadInCache(
  queryClient: QueryClient,
  queryKey: QueryKey,
  ids: "all" | string[],
): Promise<void> {
  // A refetch already in flight would put the old list back over the patch.
  await queryClient.cancelQueries({ queryKey, exact: true });
  queryClient.setQueryData<NotificationPages>(
    queryKey,
    (data) => data && markReadInCache(data, ids, new Date().toISOString()),
  );
}

export async function refreshNotifications(
  queryClient: QueryClient,
  queryKey: QueryKey,
): Promise<void> {
  // A fetch in flight may predate the change, and invalidating alone keeps a first load running.
  await queryClient.cancelQueries({ queryKey, exact: true });
  // Several components ask at once: the first starts the fetch and the others join it.
  await queryClient.invalidateQueries(
    { queryKey, exact: true },
    { cancelRefetch: false },
  );
}
