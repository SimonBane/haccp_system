import { currentInstant, instantToIso } from "@haccp/shared";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  areRowsKnownOld,
  markChanged,
  markMaybeChanged,
  seededAt,
} from "./last-change";
import { serverClock } from "@/lib/server-clock";
import { pageLoadedAt } from "./page-loaded-at";

const LIST = ["checks", "site"];

describe("seededAt", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Read this many seconds after the change, or before it when negative. */
  function readAround(seconds: number): string {
    return instantToIso(currentInstant().add({ seconds }));
  }

  it("is when the page was read, without a change", () => {
    const readAt = readAround(-20);
    expect(seededAt(new QueryClient(), LIST, readAt)).toBe(
      pageLoadedAt(readAt),
    );
  });

  it("counts a page read before the change, or within a minute after, as old", () => {
    const client = new QueryClient();
    const [before, soonAfter, later] = [-1, 59, 61].map(readAround);
    markChanged(client, LIST);
    vi.advanceTimersByTime(120_000);

    expect(seededAt(client, LIST, before)).toBe(0);
    expect(seededAt(client, LIST, soonAfter)).toBe(0);
    expect(seededAt(client, LIST, later)).toBe(pageLoadedAt(later));
  });

  it("doesn't count a change elsewhere", () => {
    const client = new QueryClient();
    markChanged(client, ["checks", "another site"], ["targets", "site"]);
    const readAt = readAround(0);

    expect(seededAt(client, LIST, readAt)).toBe(pageLoadedAt(readAt));
  });

  it("counts a page from before a possible change as old enough to reload, not to hide", () => {
    const client = new QueryClient();
    const readAt = readAround(-1);
    markMaybeChanged(client, LIST);

    expect(seededAt(client, LIST, readAt)).toBe(1);
    expect(areRowsKnownOld(client, LIST, 1)).toBe(false);

    markChanged(client, LIST);
    expect(seededAt(client, LIST, readAt)).toBe(0);
    expect(areRowsKnownOld(client, LIST, 0)).toBe(true);
  });

  it("knows loaded rows are old only after a change that also reloads them", async () => {
    const client = new QueryClient();
    client.setQueryData(LIST, []);
    const loadedAt = client.getQueryState(LIST)?.dataUpdatedAt ?? 0;
    vi.advanceTimersByTime(1000);

    await client.invalidateQueries({ queryKey: LIST });
    expect(areRowsKnownOld(client, LIST, loadedAt)).toBe(false);

    markChanged(client, LIST);
    expect(areRowsKnownOld(client, LIST, loadedAt)).toBe(true);

    // Seeded as possibly old, and really changed since.
    expect(areRowsKnownOld(client, LIST, 1)).toBe(true);

    client.setQueryData(LIST, []);
    expect(areRowsKnownOld(client, LIST, loadedAt)).toBe(false);
  });

  // Last: the clock is shared, and remembers the difference.
  it("knows the order on a device whose clock is an hour behind", () => {
    const client = new QueryClient();
    serverClock.note(readAround(3600));
    markChanged(client, LIST);

    expect(seededAt(client, LIST, readAround(3300))).toBe(0);
    expect(seededAt(client, LIST, readAround(3700))).not.toBe(0);
  });
});
