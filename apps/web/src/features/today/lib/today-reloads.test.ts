import {
  currentInstant,
  instantToIso,
  type TodayResponse,
} from "@haccp/shared";
import {
  environmentManager,
  isServer,
  onlineManager,
  QueryClient,
} from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { seededAt } from "@/lib/api/last-change";
import { queryKeys } from "@/lib/api/query-keys";
import {
  DATE,
  day,
  loaded,
  LOCATION,
  record,
  requestLog,
  settled,
  watchDay,
} from "./fixtures";
import { onTodayMessage, todayRefetchOptions } from "./today-reloads";

const ELSEWHERE = "0198f3a0-0000-7000-8000-000000000002";
const YESTERDAY = "2026-01-14";
const RECORDS = queryKeys.recordsList(LOCATION, "dateFrom=2026-01-09");

const changed = (locationId = LOCATION, date = DATE) => ({
  payload: { locationId, date },
});

describe("onTodayMessage", () => {
  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it("reloads the day on screen at once", async () => {
    const { client, reads, doneKeys } = await loaded();

    void onTodayMessage(client, LOCATION, changed());
    expect(reads).toHaveLength(2);

    reads[1]?.answer(day("a"));
    await settled();
    expect(doneKeys()).toEqual(["a"]);
  });

  it("makes one more reload for ten messages that arrive during one", async () => {
    const { client, reads, doneKeys } = await loaded();
    void onTodayMessage(client, LOCATION, changed());

    for (let sent = 0; sent < 10; sent += 1) {
      void onTodayMessage(client, LOCATION, changed());
    }
    expect(reads).toHaveLength(2);

    reads[1]?.answer(day("a"));
    await settled();
    expect(reads).toHaveLength(3);

    reads[2]?.answer(day("a", "b"));
    await settled();
    expect(reads).toHaveLength(3);
    expect(doneKeys()).toEqual(["a", "b"]);

    void onTodayMessage(client, LOCATION, changed());
    expect(reads).toHaveLength(4);
  });

  it("makes one more after a running reload that fails", async () => {
    const { client, reads, doneKeys } = await loaded("a");
    const first = onTodayMessage(client, LOCATION, changed());
    const second = onTodayMessage(client, LOCATION, changed());

    reads[1]?.fail();
    await settled();
    expect(doneKeys()).toEqual(["a"]);
    expect(reads).toHaveLength(3);

    reads[2]?.fail();
    await expect(Promise.all([first, second])).resolves.toBeDefined();
    expect(doneKeys()).toEqual(["a"]);
  });

  it("marks a day that isn't on screen, and reloads it when it is shown", async () => {
    const { client, reads, send } = await loaded();
    const queryKey = queryKeys.today(LOCATION, YESTERDAY);
    client.setQueryData(queryKey, day());
    const hidden = watchDay(client, queryKey, send);
    hidden.setOptions({ ...hidden.options, enabled: false });

    await onTodayMessage(client, LOCATION, changed(LOCATION, YESTERDAY));
    expect(reads).toHaveLength(1);

    hidden.setOptions({ ...hidden.options, enabled: true });
    expect(reads).toHaveLength(2);
  });

  it("marks a day whose screen was left, and reloads it on the way back", async () => {
    const { client, observer, reads, send } = await loaded();
    observer.destroy();

    await onTodayMessage(client, LOCATION, changed());
    expect(reads).toHaveLength(1);

    watchDay(client, queryKeys.today(LOCATION, DATE), send);
    expect(reads).toHaveLength(2);
  });

  it("makes one more after a reload that waited for the connection", async () => {
    const { client, reads } = await loaded();
    client.mount();
    onlineManager.setOnline(false);
    void client.refetchQueries({ queryKey: queryKeys.today(LOCATION, DATE) });
    void onTodayMessage(client, LOCATION, changed());
    await settled();
    expect(reads).toHaveLength(1);

    onlineManager.setOnline(true);
    await settled();
    expect(reads).toHaveLength(2);

    reads[1]?.answer(day());
    await settled();
    expect(reads).toHaveLength(3);
    client.unmount();
  });

  it("reloads nothing while a save is under way, then once", async () => {
    const { client, reads, sends, save } = await loaded();
    await save("a");

    await onTodayMessage(client, LOCATION, changed());
    expect(reads).toHaveLength(1);

    sends[0]?.answer(record("a"));
    await settled();
    reads[1]?.answer(day("a"));
    await settled();
    expect(reads).toHaveLength(2);
  });

  it("leaves it to the save when one cancels the reload it was waiting for", async () => {
    const { client, reads, sends, save, doneKeys } = await loaded();
    void onTodayMessage(client, LOCATION, changed());
    void onTodayMessage(client, LOCATION, changed());

    await save("a");
    expect(reads).toHaveLength(2);
    expect(doneKeys()).toEqual(["a"]);

    sends[0]?.answer(record("a"));
    await settled();
    reads[2]?.answer(day("a"));
    await settled();
    expect(reads).toHaveLength(3);

    void onTodayMessage(client, LOCATION, changed());
    expect(reads).toHaveLength(4);
  });

  it("reloads the location's open days when the connection is joined", async () => {
    const { client, reads, send } = await loaded();
    watchDay(client, queryKeys.today(LOCATION, YESTERDAY), send);
    reads[1]?.answer(day());
    const elsewhere = queryKeys.today(ELSEWHERE, DATE);
    client.setQueryData(elsewhere, day());
    await settled();

    void onTodayMessage(client, LOCATION, null);

    expect(reads).toHaveLength(4);
    expect(client.getQueryState(elsewhere)?.isInvalidated).toBe(false);
  });

  it("reloads every day of the location when the message names none", async () => {
    const { client, reads, send } = await loaded();
    watchDay(client, queryKeys.today(LOCATION, YESTERDAY), send);
    reads[1]?.answer(day());
    await settled();

    void onTodayMessage(client, LOCATION, {
      payload: { locationId: LOCATION },
    });

    expect(reads).toHaveLength(4);
  });

  it("reloads the location's records on screen too, once for ten messages", async () => {
    const { client } = await loaded();
    const list = requestLog<TodayResponse>();
    watchDay(client, RECORDS, list.send);
    list.log[0]?.answer(day());
    await settled();

    for (let sent = 0; sent < 10; sent += 1) {
      void onTodayMessage(client, LOCATION, changed());
    }
    expect(list.log).toHaveLength(2);

    list.log[1]?.answer(day());
    await settled();
    list.log[2]?.answer(day());
    await settled();
    expect(list.log).toHaveLength(3);
  });

  it("counts a page loaded ahead as old, even when no day was opened", () => {
    const client = new QueryClient();
    const readAt = instantToIso(currentInstant());

    void onTodayMessage(client, ELSEWHERE, changed(ELSEWHERE));

    expect(seededAt(client, queryKeys.records(ELSEWHERE), readAt)).toBe(0);
    expect(seededAt(client, queryKeys.records(LOCATION), readAt)).not.toBe(0);
  });

  it("only suspects the lists when the connection starts, or a check may have been edited", () => {
    const readAt = instantToIso(currentInstant());
    const records = queryKeys.records(LOCATION);
    const checks = queryKeys.checks(LOCATION);

    const started = new QueryClient();
    void onTodayMessage(started, LOCATION, null);
    expect(seededAt(started, records, readAt)).toBe(1);
    expect(seededAt(started, checks, readAt)).toBe(1);

    const edited = new QueryClient();
    void onTodayMessage(edited, LOCATION, {
      payload: { locationId: LOCATION },
    });
    expect(seededAt(edited, records, readAt)).toBe(0);
    expect(seededAt(edited, checks, readAt)).toBe(1);
  });

  it("marks records that aren't on screen, and leaves another location's alone", async () => {
    const { client } = await loaded();
    const elsewhere = queryKeys.recordsList(ELSEWHERE, "");
    client.setQueryData(RECORDS, day());
    client.setQueryData(elsewhere, day());

    void onTodayMessage(client, LOCATION, changed());

    expect(client.getQueryState(RECORDS)?.isInvalidated).toBe(true);
    expect(client.getQueryState(elsewhere)?.isInvalidated).toBe(false);
  });

  it.each([
    ["an empty object", {}],
    ["nothing", null],
    ["a date in words", { locationId: LOCATION, date: "tomorrow" }],
  ])("ignores a message it can't read: %s", async (_case, payload) => {
    const { client, reads } = await loaded();

    await onTodayMessage(client, LOCATION, { payload });

    expect(reads).toHaveLength(1);
  });

  it("doesn't touch another location's day on screen", async () => {
    const { client, reads } = await loaded();
    const elsewhere = queryKeys.today(ELSEWHERE, DATE);
    client.setQueryData(elsewhere, day());

    await onTodayMessage(client, LOCATION, changed(ELSEWHERE));

    expect(reads).toHaveLength(1);
    expect(client.getQueryState(elsewhere)?.isInvalidated).toBe(true);
  });
});

describe("todayRefetchOptions", () => {
  afterEach(() => {
    vi.useRealTimers();
    environmentManager.setIsServer(() => isServer);
  });

  it("doesn't reload by the clock while a save is under way", async () => {
    // Only the clock's reloads: the save's own time limit would end the save first.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    environmentManager.setIsServer(() => false);
    const { client, observer, reads, sends, save, doneKeys } = await loaded();
    observer.setOptions({
      ...observer.options,
      ...todayRefetchOptions(client, LOCATION, "disconnected"),
    });

    await vi.advanceTimersByTimeAsync(30_000);
    expect(reads).toHaveLength(2);
    reads[1]?.answer(day());
    await settled();

    await save("a");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(reads).toHaveLength(2);
    expect(doneKeys()).toEqual(["a"]);

    sends[0]?.answer(record("a"));
    await settled();
    reads[2]?.answer(day("a"));
    await settled();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(reads).toHaveLength(4);
  });
});
