import { currentInstant, instantToIso } from "@haccp/shared";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { pageLoadedAt } from "./page-loaded-at";

describe("pageLoadedAt", () => {
  function readsAfterShowing(pageTime: string) {
    const send = vi.fn(() => Promise.resolve("new"));
    const observer = new QueryObserver(new QueryClient(), {
      queryKey: ["page"],
      queryFn: send,
      initialData: "old",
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
