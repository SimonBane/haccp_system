import { currentInstant, instantToIso } from "@haccp/shared";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { markChanged, seededAt } from "./last-change";
import { serverClock } from "@/lib/server-clock";
import { pageLoadedAt } from "./page-loaded-at";

const SITE = "site";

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
    expect(seededAt(new QueryClient(), SITE, readAt)).toBe(
      pageLoadedAt(readAt),
    );
  });

  it("counts a page read before the change, or within a minute after, as old", () => {
    const client = new QueryClient();
    const [before, soonAfter, later] = [-1, 59, 61].map(readAround);
    markChanged(client, SITE);
    vi.advanceTimersByTime(120_000);

    expect(seededAt(client, SITE, before)).toBe(0);
    expect(seededAt(client, SITE, soonAfter)).toBe(0);
    expect(seededAt(client, SITE, later)).toBe(pageLoadedAt(later));
  });

  it("doesn't count a change elsewhere", () => {
    const client = new QueryClient();
    markChanged(client, "another site");
    const readAt = readAround(0);

    expect(seededAt(client, SITE, readAt)).toBe(pageLoadedAt(readAt));
  });

  // Last: the clock is shared, and remembers the difference.
  it("knows the order on a device whose clock is an hour behind", () => {
    const client = new QueryClient();
    serverClock.note(readAround(3600));
    markChanged(client, SITE);

    expect(seededAt(client, SITE, readAround(3300))).toBe(0);
    expect(seededAt(client, SITE, readAround(3700))).not.toBe(0);
  });
});
