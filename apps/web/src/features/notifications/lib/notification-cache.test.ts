import type {
  NotificationListResponse,
  NotificationResponse,
} from "@haccp/shared";
import {
  InfiniteQueryObserver,
  MutationObserver,
  QueryClient,
  QueryObserver,
} from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  markReadInCache,
  markReadOptions,
  notificationList,
  patchReadInCache,
  refetchInterval,
  refreshNotifications,
  refreshOnPing,
  type NotificationPages,
} from "./notification-cache.js";

const KEY = ["notifications", "org", "ada"];
const EARLIER = "2026-01-15T09:00:00.000Z";
const NOW = "2026-01-15T10:00:00.000Z";

function item(id: string, readAt: string | null = null): NotificationResponse {
  return {
    id,
    kind: "check_reminder",
    data: { scheduledTime: "09:00", checkNames: ["Cleaning"] },
    locationId: null,
    createdAt: EARLIER,
    readAt,
  };
}

function pages(
  unreadCount: number,
  ...loaded: NotificationResponse[][]
): NotificationPages {
  return {
    pages: loaded.map((items) => ({ items, unreadCount, nextCursor: null })),
    pageParams: loaded.map(() => null),
  };
}

function readTimes(data: NotificationPages | undefined) {
  return data?.pages.flatMap((page) => page.items.map((one) => one.readAt));
}

function counts(data: NotificationPages | undefined) {
  return data?.pages.map((page) => page.unreadCount);
}

/** A mounted query whose requests are answered by hand. */
function watched() {
  const client = new QueryClient();
  const requests: ((data: NotificationPages) => void)[] = [];
  const observer = new QueryObserver<NotificationPages>(client, {
    queryKey: KEY,
    queryFn: () =>
      new Promise<NotificationPages>((resolve) => requests.push(resolve)),
  });
  observer.subscribe(() => {});
  const data = () => client.getQueryData<NotificationPages>(KEY);
  return { client, requests, data };
}

const settled = () =>
  vi.isFakeTimers()
    ? vi.advanceTimersByTimeAsync(1)
    : new Promise((resolve) => setTimeout(resolve, 0));

describe("markReadInCache", () => {
  it("marks one as read and lowers the count once, also when it was read already", () => {
    const once = markReadInCache(
      pages(2, [item("a")], [item("b")]),
      ["b"],
      NOW,
    );

    expect(readTimes(once)).toEqual([null, NOW]);
    expect(counts(once)).toEqual([1, 1]);

    const twice = markReadInCache(once, ["b"], "2026-01-15T11:00:00.000Z");

    expect(readTimes(twice)).toEqual([null, NOW]);
    expect(counts(twice)).toEqual([1, 1]);
  });

  it("never lowers the count below 0", () => {
    const marked = markReadInCache(pages(0, [item("a")]), ["a"], NOW);

    expect(counts(marked)).toEqual([0]);
  });

  it("marks all loaded ones as read and sets the count to 0", () => {
    const marked = markReadInCache(
      pages(30, [item("a"), item("b", EARLIER)], [item("c")]),
      "all",
      NOW,
    );

    expect(readTimes(marked)).toEqual([NOW, EARLIER, NOW]);
    expect(counts(marked)).toEqual([0, 0]);
  });
});

describe("patchReadInCache", () => {
  it("is not overwritten by a refetch already in flight", async () => {
    const { client, requests, data } = watched();
    requests[0]?.(pages(1, [item("a")]));
    await settled();
    void client.refetchQueries({ queryKey: KEY });

    await patchReadInCache(client, KEY, ["a"]);
    requests[1]?.(pages(1, [item("a")]));
    await settled();

    expect(counts(data())).toEqual([0]);
  });
});

describe("refreshNotifications", () => {
  it.each(["the first load", "a refetch"])(
    "asks again when %s is still in flight",
    async (inFlight) => {
      const { client, requests, data } = watched();
      if (inFlight === "a refetch") {
        requests[0]?.(pages(0, []));
        await settled();
        void client.refetchQueries({ queryKey: KEY });
      }
      const before = requests.length;

      void refreshNotifications(client, KEY);
      await settled();

      expect(requests).toHaveLength(before + 1);
      requests.at(-1)?.(pages(1, [item("new")]));
      await settled();
      expect(counts(data())).toEqual([1]);
    },
  );

  it("sends one request when several listeners ask at once", async () => {
    const { client, requests } = watched();
    requests[0]?.(pages(0, []));
    await settled();

    void refreshNotifications(client, KEY);
    void refreshNotifications(client, KEY);
    void refreshNotifications(client, KEY);
    await settled();

    expect(requests).toHaveLength(2);
  });
});

describe("refetchInterval", () => {
  it("makes up for a lost ping also while connected, only less often", () => {
    expect(refetchInterval("disconnected")).toBe(30_000);
    expect(refetchInterval("connected")).toBe(5 * 60_000);
  });
});

/** A mounted infinite query, as the list uses it, whose requests are answered by hand. */
function watchedList() {
  const client = new QueryClient();
  const requests: {
    cursor: string | null;
    answer: (page: NotificationListResponse) => void;
    fail: (error: Error) => void;
  }[] = [];
  const observer = new InfiniteQueryObserver(client, {
    queryKey: KEY,
    queryFn: ({ pageParam }) =>
      new Promise<NotificationListResponse>((answer, fail) =>
        requests.push({ cursor: pageParam, answer, fail }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    retry: false,
  });
  observer.subscribe(() => {});
  const list = () => notificationList(observer.getCurrentResult());
  const data = () => client.getQueryData<NotificationPages>(KEY);
  const ids = () =>
    data()?.pages.flatMap((page) => page.items.map((one) => one.id));
  return { client, requests, list, data, ids };
}

function page(
  items: NotificationResponse[],
  nextCursor: string | null = null,
): NotificationListResponse {
  return {
    items,
    unreadCount: items.filter((one) => !one.readAt).length,
    nextCursor,
  };
}

describe("notificationList", () => {
  it("does not let Show more take a running refresh's place, and is busy meanwhile", async () => {
    const { client, requests, list, ids } = watchedList();
    requests[0]?.answer(page([item("a")], "a"));
    await settled();
    void refreshNotifications(client, KEY);
    await settled();

    list().showMore();
    expect(list().isLoadingMore).toBe(true);
    requests[1]?.answer(page([item("new"), item("a")], "a"));
    await settled();

    expect(ids()).toEqual(["new", "a"]);
    expect(list().isLoadingMore).toBe(false);

    list().showMore();
    expect(list().isLoadingMore).toBe(true);
    expect(requests.at(-1)?.cursor).toBe("a");
    requests.at(-1)?.answer(page([item("old")]));
    await settled();

    expect(ids()).toEqual(["new", "a", "old"]);
    expect(list().hasMore).toBe(false);
  });

  it("tells a failed first load from an empty inbox", async () => {
    const { requests, list } = watchedList();
    expect(list()).toMatchObject({ isPending: true, isError: false });

    requests[0]?.fail(new Error("down"));
    await settled();

    expect(list()).toMatchObject({ isPending: false, isError: true });
  });

  it("keeps the list when a later refresh fails", async () => {
    const { client, requests, list } = watchedList();
    requests[0]?.answer(page([item("a")]));
    await settled();

    void refreshNotifications(client, KEY);
    await settled();
    requests[1]?.fail(new Error("down"));
    await settled();

    expect(list()).toMatchObject({ isError: false, unreadCount: 1 });
  });
});

/** Mark-reads on a loaded list, whose POSTs are answered by hand. */
async function markingList(first: NotificationListResponse) {
  const watchedQuery = watchedList();
  const { client, requests } = watchedQuery;
  requests[0]?.answer(first);
  await settled();

  const posts: { succeed: () => void; fail: () => void }[] = [];
  const send = () =>
    new Promise<void>((resolve, reject) =>
      posts.push({
        succeed: resolve,
        fail: () => reject(new Error("down")),
      }),
    );

  async function mark(ids: "all" | string[]) {
    const mutation = new MutationObserver(
      client,
      markReadOptions(client, KEY, { send, ids: () => ids }),
    );
    void mutation.mutate(undefined).catch(() => {});
    await settled();
  }

  return { ...watchedQuery, posts, mark };
}

describe("markReadOptions", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Until the ping that our own mark-read causes has had its time to arrive. */
  const pingTime = () => vi.advanceTimersByTimeAsync(1_000);

  it("refreshes once, when the last mark-read has settled", async () => {
    const { requests, posts, mark } = await markingList(
      page([item("a"), item("b")]),
    );
    await mark(["a"]);
    await mark(["b"]);

    posts[0]?.succeed();
    await pingTime();
    expect(requests).toHaveLength(1);

    posts[1]?.succeed();
    await pingTime();
    expect(requests).toHaveLength(2);
  });

  it("shows nothing as read when the mark-reads and the refresh all fail", async () => {
    const { requests, posts, mark, data } = await markingList(
      page([item("a"), item("b")]),
    );
    await mark(["a"]);
    await mark(["b"]);
    expect(counts(data())).toEqual([0]);

    posts[0]?.fail();
    await settled();
    posts[1]?.fail();
    await pingTime();
    requests[1]?.fail(new Error("down"));
    await settled();

    expect(readTimes(data())).toEqual([null, null]);
    expect(counts(data())).toEqual([2]);
  });

  it("gives back the count of a failed mark-all that had nothing unread loaded", async () => {
    const { posts, mark, data } = await markingList({
      items: [item("a", EARLIER)],
      unreadCount: 5,
      nextCursor: null,
    });
    await mark("all");
    expect(counts(data())).toEqual([0]);

    posts[0]?.fail();
    await settled();

    expect(counts(data())).toEqual([5]);
    expect(readTimes(data())).toEqual([EARLIER]);
  });

  it("does not add to a count that a newer fetch has already corrected", async () => {
    const { client, requests, posts, mark, data } = await markingList(
      page([item("a"), item("b")]),
    );
    await mark(["a"]);
    void client.refetchQueries({ queryKey: KEY });
    requests[1]?.answer(page([item("a"), item("b")]));
    await settled();

    posts[0]?.fail();
    await settled();

    expect(counts(data())).toEqual([2]);
  });

  it("keeps the others read when the ping of the first of two arrives", async () => {
    const { client, requests, posts, mark, data } = await markingList(
      page([item("a"), item("b")]),
    );
    await mark(["a"]);
    await mark(["b"]);

    posts[0]?.succeed();
    void refreshOnPing(client, KEY);
    await pingTime();

    expect(requests).toHaveLength(1);
    expect(counts(data())).toEqual([0]);
  });

  it.each([
    ["before its own answer", 0],
    ["just after its own answer", 300],
  ])("refreshes once when its ping arrives %s", async (_case, pingAfterMs) => {
    const { client, requests, posts, mark } = await markingList(
      page([item("a")]),
    );
    await mark(["a"]);

    if (pingAfterMs === 0) {
      void refreshOnPing(client, KEY);
    }
    posts[0]?.succeed();
    await vi.advanceTimersByTimeAsync(pingAfterMs);
    if (pingAfterMs > 0) {
      void refreshOnPing(client, KEY);
    }
    await pingTime();

    expect(requests).toHaveLength(2);
  });

  it.each(["succeeds", "fails"] as const)(
    "shows what arrived during a mark-read that %s",
    async (outcome) => {
      const { client, requests, posts, mark, ids } = await markingList(
        page([item("a")]),
      );
      await mark(["a"]);
      void refreshOnPing(client, KEY);

      if (outcome === "succeeds") {
        posts[0]?.succeed();
      } else {
        posts[0]?.fail();
      }
      await pingTime();
      requests[1]?.answer(page([item("new"), item("a", NOW)]));
      await settled();

      expect(ids()).toEqual(["new", "a"]);
    },
  );

  it("refreshes at once for a ping without a mark-read under way", async () => {
    const { client, requests } = await markingList(page([item("a")]));

    void refreshOnPing(client, KEY);
    await settled();

    expect(requests).toHaveLength(2);
  });
});
