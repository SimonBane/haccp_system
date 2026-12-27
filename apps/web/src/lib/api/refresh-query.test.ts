import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { refreshQuery } from "./refresh-query.js";

const KEY = ["things", "org"];

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A mounted query whose requests are answered by hand. */
function watched() {
  const client = new QueryClient();
  const requests: ((data: string) => void)[] = [];
  new QueryObserver<string>(client, {
    queryKey: KEY,
    queryFn: () => new Promise<string>((resolve) => requests.push(resolve)),
  }).subscribe(() => {});
  const data = () => client.getQueryData<string>(KEY);
  return { client, requests, data };
}

describe("refreshQuery", () => {
  it.each(["the first load", "a refetch"])(
    "asks again when %s is still in flight",
    async (inFlight) => {
      const { client, requests, data } = watched();
      if (inFlight === "a refetch") {
        requests[0]?.("old");
        await settled();
        void client.refetchQueries({ queryKey: KEY });
      }
      const before = requests.length;

      void refreshQuery(client, KEY);
      await settled();

      expect(requests).toHaveLength(before + 1);
      requests.at(-1)?.("new");
      await settled();
      expect(data()).toBe("new");
    },
  );

  it("sends one request when several listeners ask at once", async () => {
    const { client, requests } = watched();
    requests[0]?.("old");
    await settled();

    void refreshQuery(client, KEY);
    void refreshQuery(client, KEY);
    void refreshQuery(client, KEY);
    await settled();

    expect(requests).toHaveLength(2);
  });
});
