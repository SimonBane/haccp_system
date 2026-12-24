import { InfiniteQueryObserver } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/env", () => ({
  env: { NEXT_PUBLIC_API_URL: "https://api.example.test" },
}));

const reportError = vi.hoisted(() => vi.fn());
vi.mock("./error-reporting", () => ({
  reportUnexpectedWebError: reportError,
}));

import { ApiRequestError } from "./api-utils.js";
import { createQueryClient, shouldRetryQuery } from "./query-client.js";

function requestError(status: number) {
  return new ApiRequestError("safe", {
    code: status >= 500 ? "INTERNAL_SERVER_ERROR" : "VALIDATION_ERROR",
    kind: "api",
    status,
    requestId: `request-${status}`,
  });
}

describe("query error policy", () => {
  it("retries network and 5xx failures once, but never retries 4xx", () => {
    expect(shouldRetryQuery(0, requestError(400))).toBe(false);
    expect(shouldRetryQuery(0, requestError(500))).toBe(true);
    expect(
      shouldRetryQuery(
        0,
        new ApiRequestError("offline", {
          code: "NETWORK_ERROR",
          kind: "network",
        }),
      ),
    ).toBe(true);
    expect(shouldRetryQuery(1, requestError(500))).toBe(false);
  });

  it("shows mutation errors globally unless the mutation handles them", async () => {
    const showError = vi.fn();
    const client = createQueryClient({ showError });
    const error = requestError(400);

    await expect(
      client
        .getMutationCache()
        .build(client, { mutationFn: async () => Promise.reject(error) })
        .execute(undefined),
    ).rejects.toBe(error);
    expect(showError).toHaveBeenCalledOnce();

    showError.mockClear();
    await expect(
      client
        .getMutationCache()
        .build(client, {
          mutationFn: async () => Promise.reject(error),
          meta: { handlesError: true },
        })
        .execute(undefined),
    ).rejects.toBe(error);
    expect(showError).not.toHaveBeenCalled();
  });

  it("toasts failed background refreshes but not failed initial loads", async () => {
    const showError = vi.fn();
    const client = createQueryClient({ showError });
    const error = requestError(400);

    await expect(
      client.fetchQuery({
        queryKey: ["initial"],
        queryFn: async () => Promise.reject(error),
      }),
    ).rejects.toBe(error);
    expect(showError).not.toHaveBeenCalled();

    client.setQueryData(["background"], { ok: true });
    await expect(
      client.fetchQuery({
        queryKey: ["background"],
        queryFn: async () => Promise.reject(error),
        staleTime: 0,
      }),
    ).rejects.toBe(error);
    expect(showError).toHaveBeenCalledOnce();
  });

  async function failRefetch(meta?: { quietRefetch: boolean }) {
    const showError = vi.fn();
    const client = createQueryClient({ showError });
    const error = requestError(500);
    client.setQueryData(["loaded"], { ok: true });

    await expect(
      client.fetchQuery({
        queryKey: ["loaded"],
        queryFn: async () => Promise.reject(error),
        staleTime: 0,
        retry: false,
        meta,
      }),
    ).rejects.toBe(error);

    return { showError, error };
  }

  it("shows no toast when a quiet query fails to refetch, and still reports it", async () => {
    const { showError, error } = await failRefetch({ quietRefetch: true });

    expect(showError).not.toHaveBeenCalled();
    expect(reportError).toHaveBeenCalledWith(error);
  });

  it("still shows a toast for other queries that fail to refetch", async () => {
    const { showError, error } = await failRefetch();

    expect(showError).toHaveBeenCalledExactlyOnceWith(error);
  });

  it("shows a toast when a quiet query's next page fails, and is quiet again for the refetch after it", async () => {
    const showError = vi.fn();
    const client = createQueryClient({ showError });
    let failing = false;
    const observer = new InfiniteQueryObserver(client, {
      queryKey: ["paged"],
      queryFn: ({ pageParam }) =>
        failing
          ? Promise.reject(requestError(500))
          : Promise.resolve(pageParam),
      initialPageParam: 1,
      getNextPageParam: (lastPage) => lastPage + 1,
      meta: { quietRefetch: true },
      retry: false,
    });
    const unsubscribe = observer.subscribe(() => {});
    await vi.waitFor(() =>
      expect(observer.getCurrentResult().isSuccess).toBe(true),
    );
    failing = true;

    await observer.fetchNextPage();
    expect(showError).toHaveBeenCalledOnce();

    await observer.refetch();
    expect(showError).toHaveBeenCalledOnce();
    unsubscribe();
  });
});
