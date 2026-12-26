import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import {
  claimFailure,
  failureFor,
  failureKey,
  failureQueryOptions,
  forgetFailure,
  forgetOthersFailures,
  shownBeside,
  tellElsewhere,
  type KeptFailure,
} from "./save-failure.js";

const KEY = ["notification-settings", "ada"];
const ERROR = new Error("down");

const kept = (client: QueryClient, key: readonly unknown[] = KEY) =>
  client.getQueryData<KeptFailure | null>(failureKey(key));

function keep(client = new QueryClient(), key = KEY, error = ERROR) {
  tellElsewhere(client, key, error, { isPhone: true, toast: () => {} });
  return client;
}

describe("tellElsewhere", () => {
  it("shows a toast on a computer, and keeps nothing for later", () => {
    const client = new QueryClient();
    const toast = vi.fn();

    tellElsewhere(client, KEY, ERROR, { isPhone: false, toast });

    expect(toast).toHaveBeenCalledExactlyOnceWith(ERROR);
    expect(kept(client)).toBeUndefined();
  });

  it("keeps it on a phone, where toasts don't render", () => {
    const client = new QueryClient();
    const toast = vi.fn();

    tellElsewhere(client, KEY, ERROR, { isPhone: true, toast });

    expect(toast).not.toHaveBeenCalled();
    expect(kept(client)?.error).toBe(ERROR);
  });

  it("is then no longer shown beside the control that asked", () => {
    const error = new Error("down");
    expect(shownBeside(error)).toBe(error);

    tellElsewhere(new QueryClient(), KEY, error, {
      isPhone: false,
      toast: () => {},
    });

    expect(shownBeside(error)).toBeNull();
    expect(shownBeside(null)).toBeNull();
  });
});

describe("a kept failure", () => {
  const first = Symbol("first opening");
  const second = Symbol("second opening");

  it("is shown by the first popup to open, and by no later one", () => {
    const client = keep();
    expect(failureFor(kept(client), first)).toBe(ERROR);

    claimFailure(client, KEY, first);
    claimFailure(client, KEY, second);

    expect(failureFor(kept(client), first)).toBe(ERROR);
    expect(failureFor(kept(client), second)).toBeNull();
  });

  it("waits for a popup however long, also after one has watched", () => {
    vi.useFakeTimers();
    // The browser's default: outside one, nothing is ever collected.
    const client = new QueryClient({
      defaultOptions: { queries: { gcTime: 5 * 60_000 } },
    });
    const watch = () =>
      new QueryObserver<KeptFailure | null>(
        client,
        failureQueryOptions(KEY),
      ).subscribe(() => {});
    watch()();

    vi.advanceTimersByTime(4 * 60_000);
    keep(client);
    vi.advanceTimersByTime(60 * 60_000);
    vi.useRealTimers();

    expect(kept(client)?.error).toBe(ERROR);
  });

  it("goes once forgotten", () => {
    const client = keep();

    forgetFailure(client, KEY);

    expect(failureFor(kept(client), first)).toBeNull();
  });

  it("does not outlast a change of person", () => {
    const client = keep();
    const other = ["notification-settings", "grace"];
    keep(client, other);
    client.setQueryData(KEY, "ada's settings");

    forgetOthersFailures(client, other);

    expect(kept(client)).toBeUndefined();
    expect(kept(client, other)?.error).toBe(ERROR);
    expect(client.getQueryData(KEY)).toBe("ada's settings");
  });
});
