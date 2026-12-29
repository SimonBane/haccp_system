import { currentInstant, instantToIso } from "@haccp/shared";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WEB_API_ERROR_CODE } from "@/lib/api/api-utils";
import { queryKeys } from "@/lib/api/query-keys";
import { DATE, day, LOCATION, watchDay } from "./fixtures";
import { pageLoadedAt, READ_TIME_LIMIT_MS, readToday } from "./read-today";
import { onTodayMessage } from "./today-reloads";

type Sent = {
  path: string;
  signal: AbortSignal | null | undefined;
  answer: () => void;
};

/** Requests answered by hand, and never otherwise: nothing here listens to the signal. */
function fetchByHand() {
  const sent: Sent[] = [];
  const fetchJson = <T>(
    path: string,
    _schema: { parse: (data: unknown) => T },
    init?: RequestInit,
  ) =>
    new Promise<T>((resolve) =>
      sent.push({
        path,
        signal: init?.signal,
        answer: () => resolve(day() as T),
      }),
    );
  return { sent, fetchJson };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("readToday", () => {
  it("asks for the location's day, and leaves no timer behind once answered", async () => {
    const { sent, fetchJson } = fetchByHand();
    const read = readToday(fetchJson, LOCATION, DATE);

    expect(sent[0]?.path).toBe(`/locations/${LOCATION}/today?date=${DATE}`);
    sent[0]?.answer();

    await expect(read).resolves.toMatchObject({ date: DATE });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("gives up on a read that never answers, and then reloads for a message that came meanwhile", async () => {
    const { sent, fetchJson } = fetchByHand();
    const client = new QueryClient();
    const observer = watchDay(client, queryKeys.today(LOCATION, DATE), () =>
      readToday(fetchJson, LOCATION, DATE),
    );
    sent[0]?.answer();
    await vi.advanceTimersByTimeAsync(0);
    const message = { payload: { locationId: LOCATION, date: DATE } };
    void onTodayMessage(client, LOCATION, message);
    void onTodayMessage(client, LOCATION, message);

    await vi.advanceTimersByTimeAsync(READ_TIME_LIMIT_MS - 1);
    expect(sent).toHaveLength(2);
    expect(sent[1]?.signal?.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(READ_TIME_LIMIT_MS).toBe(30_000);
    expect(sent[1]?.signal?.aborted).toBe(true);
    expect(observer.getCurrentResult().error).toMatchObject({
      code: WEB_API_ERROR_CODE.NETWORK,
    });
    expect(sent).toHaveLength(3);
  });
});

describe("pageLoadedAt", () => {
  function readsAfterShowing(pageTime: string) {
    const send = vi.fn(() => Promise.resolve(day("a")));
    const observer = new QueryObserver(new QueryClient(), {
      queryKey: queryKeys.today(LOCATION, DATE),
      queryFn: send,
      initialData: day(),
      initialDataUpdatedAt: () => pageLoadedAt(pageTime),
      staleTime: 15_000,
    });
    observer.subscribe(() => {})();
    return send.mock.calls.length;
  }

  it("reloads a page that the browser's Back button brought back", () => {
    const tenMinutesAgo = currentInstant().subtract({ minutes: 10 });
    expect(readsAfterShowing(instantToIso(tenMinutesAgo))).toBe(1);
    expect(readsAfterShowing(instantToIso(currentInstant()))).toBe(0);
  });

  it("is never in the future on a device whose clock is behind", () => {
    const inAnHour = instantToIso(currentInstant().add({ hours: 1 }));
    expect(pageLoadedAt(inAnHour)).toBeLessThanOrEqual(
      currentInstant().epochMilliseconds,
    );
  });
});
