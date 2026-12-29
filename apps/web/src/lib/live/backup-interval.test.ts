import { describe, expect, it } from "vitest";
import { backupInterval } from "./backup-interval";

describe("backupInterval", () => {
  it("makes up for a lost ping also while connected, only less often", () => {
    expect(backupInterval("disconnected")).toBe(30_000);
    expect(backupInterval("connected")).toBe(5 * 60_000);
  });
});
