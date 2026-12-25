import type { NotificationListResponse } from "@haccp/shared";
import type {
  InfiniteData,
  InfiniteQueryObserverResult,
  QueryClient,
  QueryKey,
  UseMutationOptions,
} from "@tanstack/react-query";
import type { LiveStatus } from "@/lib/live/live-connection";

/** How long our own mark-read's ping may take to come back. */
const OWN_PING_MS = 1_000;

export type NotificationPages = InfiniteData<
  NotificationListResponse,
  string | null
>;

/** What one mark-read changed, so that only that is taken back if it fails. */
type ReadPatch = { readAt: string; ids: string[]; count: number };

export function refetchInterval(liveStatus: LiveStatus): number {
  // While connected too: a ping is sent once, and can get lost.
  return liveStatus === "disconnected" ? 30_000 : 5 * 60_000;
}

export function notificationList(
  query: InfiniteQueryObserverResult<InfiniteData<NotificationListResponse>>,
) {
  return {
    unreadCount: query.data?.pages[0]?.unreadCount ?? 0,
    hasMore: query.hasNextPage,
    // Never in place of a running refresh: the next page would arrive and the refresh be forgotten.
    showMore: () => void query.fetchNextPage({ cancelRefetch: false }),
    // Busy during a refresh too, as a tap then only joins it.
    isLoadingMore: query.isFetching,
    isPending: query.isPending,
    // A failed first load is not an empty inbox.
    isError: query.isError && !query.data,
    error: query.error,
    retry: () => void query.refetch(),
  };
}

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

// Not a snapshot restore: that would bring back what another failed mark-read had patched.
function unmarkReadInCache(
  data: NotificationPages,
  patch: ReadPatch,
): NotificationPages {
  let found = false;
  const pages = data.pages.map((page) => ({
    ...page,
    items: page.items.map((item) => {
      if (item.readAt !== patch.readAt || !patch.ids.includes(item.id)) {
        return item;
      }
      found = true;
      return { ...item, readAt: null };
    }),
  }));
  // None of its marks left means a newer fetch replaced them, count and all.
  const count = found || patch.ids.length === 0 ? patch.count : 0;

  return {
    ...data,
    pages: pages.map((page) => ({
      ...page,
      unreadCount: page.unreadCount + count,
    })),
  };
}

export async function patchReadInCache(
  queryClient: QueryClient,
  queryKey: QueryKey,
  ids: "all" | string[],
): Promise<ReadPatch | undefined> {
  // A refetch already in flight would put the old list back over the patch.
  await queryClient.cancelQueries({ queryKey, exact: true });
  const before = queryClient.getQueryData<NotificationPages>(queryKey);
  if (!before) {
    return;
  }

  const readAt = new Date().toISOString();
  const after = markReadInCache(before, ids, readAt);
  queryClient.setQueryData(queryKey, after);

  return {
    readAt,
    ids: before.pages
      .flatMap((page) => page.items)
      .filter(
        (item) => !item.readAt && (ids === "all" || ids.includes(item.id)),
      )
      .map((item) => item.id),
    count:
      (before.pages[0]?.unreadCount ?? 0) - (after.pages[0]?.unreadCount ?? 0),
  };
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

const markReadKey = (queryKey: QueryKey) => [...queryKey, "mark-read"];

export async function refreshOnPing(
  queryClient: QueryClient,
  queryKey: QueryKey,
): Promise<void> {
  // A mark-read under way refreshes when it settles; now, its rows could come back as unread.
  if (queryClient.isMutating({ mutationKey: markReadKey(queryKey) }) === 0) {
    await refreshNotifications(queryClient, queryKey);
  }
}

export function markReadOptions<TVariables>(
  queryClient: QueryClient,
  queryKey: QueryKey,
  {
    send,
    ids,
  }: {
    send: (variables: TVariables) => Promise<void>;
    ids: (variables: TVariables) => "all" | string[];
  },
): UseMutationOptions<void, Error, TVariables, ReadPatch | undefined> {
  const mutationKey = markReadKey(queryKey);

  return {
    mutationKey,
    mutationFn: send,
    onMutate: (variables) =>
      patchReadInCache(queryClient, queryKey, ids(variables)),
    onError: (_error, _variables, patch) => {
      if (patch) {
        queryClient.setQueryData<NotificationPages>(
          queryKey,
          (data) => data && unmarkReadInCache(data, patch),
        );
      }
    },
    onSettled: async () => {
      // Still under way meanwhile, so its own ping doesn't cause a second refresh.
      await new Promise((resolve) => setTimeout(resolve, OWN_PING_MS));
      // An earlier refetch would show the ones still on their way as unread.
      if (queryClient.isMutating({ mutationKey }) === 1) {
        void refreshNotifications(queryClient, queryKey);
      }
    },
  };
}
