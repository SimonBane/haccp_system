import { expect, it, vi } from "vitest";
import { whilePending } from "./while-pending";

it("keeps the flag on until the work is done", async () => {
  const setPending = vi.fn();
  const result = await whilePending(setPending, () => {
    expect(setPending.mock.calls).toEqual([[true]]);
    return Promise.resolve("saved");
  });
  expect(result).toBe("saved");
  expect(setPending.mock.calls).toEqual([[true], [false]]);
});

it("turns the flag off and passes the error on when the work fails", async () => {
  const setPending = vi.fn();
  await expect(
    whilePending(setPending, () => Promise.reject(new Error("offline"))),
  ).rejects.toThrow("offline");
  expect(setPending).toHaveBeenLastCalledWith(false);
});
