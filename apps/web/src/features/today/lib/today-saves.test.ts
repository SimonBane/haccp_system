import { currentInstant, instantToIso } from "@haccp/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { seededAt } from "@/lib/api/last-change";
import { queryKeys } from "@/lib/api/query-keys";
import {
  DATE,
  day,
  loaded,
  LOCATION,
  record,
  SAVED_AT,
  settled,
} from "./fixtures";
import {
  isSavingToday,
  pendingSaves,
  reloadToday,
  savedKeyOf,
  savingKeys,
} from "./today-saves";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("todaySaveOptions", () => {
  it("puts back only the item that failed", async () => {
    const { sends, doneKeys, save } = await loaded();

    await save("a", "b", "c");
    expect(doneKeys()).toEqual(["a", "b", "c"]);

    sends[0]?.fail();
    sends[1]?.answer(record("b"));
    sends[2]?.fail();
    await settled();

    expect(doneKeys()).toEqual(["b"]);
  });

  it("keeps another save's mark when a later one fails", async () => {
    const { sends, doneKeys, save } = await loaded();

    await save("a");
    await save("b");
    sends[1]?.fail();
    await settled();
    expect(doneKeys()).toEqual(["a"]);

    sends[0]?.answer(record("a"));
    await settled();
    expect(doneKeys()).toEqual(["a"]);
  });

  it("takes the server's id and time after a save", async () => {
    const { sends, item: shown, save } = await loaded();

    await save("a");
    expect(shown("a")?.completedAt).not.toBe(SAVED_AT);

    sends[0]?.answer(record("a"));
    await settled();

    expect(shown("a")).toMatchObject({
      recordId: "record-a",
      completedAt: SAVED_AT,
    });
  });

  it("reloads once, after the last save of a round", async () => {
    const { client, reads, sends, save } = await loaded();

    await save("a", "b", "c");
    sends[2]?.answer(record("c"));
    await settled();
    sends[0]?.fail();
    await settled();
    expect(reads).toHaveLength(1);
    expect(isSavingToday(client, LOCATION)).toBe(true);

    sends[1]?.answer(record("b"));
    await settled();
    expect(reads).toHaveLength(2);
    expect(isSavingToday(client, LOCATION)).toBe(false);
  });

  it("doesn't count a Records reload from before the save as new", async () => {
    const { client, sends, save } = await loaded();
    const queryKey = [...queryKeys.records(LOCATION), "list"];
    client.setQueryData(queryKey, "old");
    let answer = (_rows: string) => {};
    const reload = client
      .fetchQuery({
        queryKey,
        queryFn: () => new Promise<string>((resolve) => (answer = resolve)),
      })
      .catch(() => {});

    await save("a");
    sends[0]?.answer(record("a"));
    await settled();
    answer("still old");
    await reload;

    expect(client.getQueryState(queryKey)?.isInvalidated).toBe(true);
  });

  it("counts a page loaded ahead as old after the last save", async () => {
    const { client, sends, save } = await loaded();
    const readAt = instantToIso(currentInstant());
    await save("a");
    expect(seededAt(client, queryKeys.records(LOCATION), readAt)).not.toBe(0);

    sends[0]?.answer(record("a"));
    await settled();
    expect(seededAt(client, queryKeys.records(LOCATION), readAt)).toBe(0);
  });

  it("still reloads once when the whole round ends at the same moment", async () => {
    const { reads, sends, save } = await loaded();

    await save("a", "b", "c");
    for (const send of sends) send.fail();
    await settled();

    expect(reads).toHaveLength(2);
  });

  it("doesn't bring a done check back when an old reload was under way", async () => {
    const { client, reads, sends, doneKeys, save } = await loaded();

    void client.refetchQueries({ queryKey: queryKeys.today(LOCATION, DATE) });
    expect(reads).toHaveLength(2);
    await save("a");
    reads[1]?.answer(day());
    await settled();
    expect(doneKeys()).toEqual(["a"]);

    sends[0]?.answer(record("a"));
    await settled();
    expect(doneKeys()).toEqual(["a"]);
  });

  it("sends nothing without a connection, and takes the mark back", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    const { sends, doneKeys, save } = await loaded();

    await save("a", "b");

    expect(sends).toHaveLength(0);
    expect(doneKeys()).toEqual([]);
  });

  it("leaves the day alone until a new entry has been saved", async () => {
    const { reads, sends, data, saveEntry } = await loaded("a");
    const before = data();

    await saveEntry();
    sends[0]?.answer(record("entry"));
    await settled();

    expect(data()).toBe(before);
    expect(reads).toHaveLength(2);
  });
});

describe("reloadToday", () => {
  it("joins the reload that the last save started", async () => {
    const { client, reads, sends, save, doneKeys } = await loaded();
    await save("a");
    sends[0]?.fail();
    await settled();

    const reload = reloadToday(client, LOCATION, DATE);
    await settled();
    expect(reads).toHaveLength(2);

    reads[1]?.answer(day("a"));
    await reload;
    expect(doneKeys()).toEqual(["a"]);
  });

  it("rejects when the reload fails", async () => {
    const { client, reads } = await loaded();
    const down = new Error("down");

    const reload = reloadToday(client, LOCATION, DATE);
    const outcome = expect(reload).rejects.toBe(down);
    await settled();
    reads[1]?.fail(down);

    await outcome;
  });

  it("rejects without a connection, instead of waiting for one", async () => {
    const { client } = await loaded();
    vi.stubGlobal("navigator", { onLine: false });

    await expect(reloadToday(client, LOCATION, DATE)).rejects.toMatchObject({
      kind: "network",
    });
  });

  it("waits for the saves under way", async () => {
    const { client, reads, sends, save, doneKeys } = await loaded();
    await save("a");

    const reload = reloadToday(client, LOCATION, DATE);
    await settled();
    expect(reads).toHaveLength(1);

    sends[0]?.answer(record("a"));
    await settled();
    expect(reads).toHaveLength(2);
    reads[1]?.answer(day("a"));
    await reload;
    expect(doneKeys()).toEqual(["a"]);
  });

  it("starts again when a new save cancelled it", async () => {
    const { client, reads, sends, save, doneKeys } = await loaded();
    const finished = vi.fn();
    const reload = reloadToday(client, LOCATION, DATE).then(finished);
    await settled();
    expect(reads).toHaveLength(2);

    await save("a");
    expect(finished).not.toHaveBeenCalled();

    sends[0]?.answer(record("a"));
    await settled();
    reads[2]?.answer(day("a", "b"));
    await reload;
    expect(reads).toHaveLength(3);
    expect(doneKeys()).toEqual(["a", "b"]);
  });
});

describe("savingKeys", () => {
  const nothing: ReadonlySet<string> = new Set();

  it("includes a save this page didn't start, and drops it when it ends", async () => {
    const { client, sends, save, saveEntry } = await loaded();
    const pending = () =>
      client.getMutationCache().findAll(pendingSaves(LOCATION)).map(savedKeyOf);

    await save("a", "b");
    await saveEntry();
    expect([...savingKeys(nothing, nothing, pending())]).toEqual(["a", "b"]);

    sends[0]?.answer(record("a"));
    await settled();
    expect([...savingKeys(nothing, nothing, pending())]).toEqual(["b"]);
  });

  it("stays the same object until its contents change", () => {
    const sending = savingKeys(nothing, new Set(["a"]), []);

    expect(savingKeys(sending, new Set(["a"]), ["a", null])).toBe(sending);
    expect(savingKeys(sending, nothing, ["a"])).toBe(sending);
    expect([...savingKeys(sending, nothing, ["b"])]).toEqual(["b"]);
    expect(savingKeys(nothing, new Set(), [null])).toBe(nothing);
  });
});
