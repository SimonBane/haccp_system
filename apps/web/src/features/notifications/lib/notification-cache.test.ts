import type { NotificationResponse } from "@haccp/shared";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import {
  markReadInCache,
  patchReadInCache,
  refreshNotifications,
  type NotificationPages,
} from "./notification-cache.js";

const KEY = ["notifications", "org", "ada"];
const EARLIER = "2026-01-15T09:00:00.000Z";
const NOW = "2026-01-15T10:00:00.000Z";

function item(id: string, readAt: string | null = null): NotificationResponse {
  return {
    id,
    kind: "test",
    data: {},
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

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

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
