import { describe, expect, it } from "vitest";
import { progressSegments } from "./progress";

describe("progressSegments", () => {
  it("lays passed, deviations and remaining end to end over the whole", () => {
    expect(progressSegments({ total: 8, done: 4, deviations: 1 })).toEqual([
      { status: "passed", count: 3, start: 0, percent: 37.5 },
      { status: "deviations", count: 1, start: 37.5, percent: 12.5 },
      { status: "remaining", count: 4, start: 50, percent: 50 },
    ]);
  });

  it("keeps a status with nothing in it, so the breakdown can say zero", () => {
    expect(progressSegments({ total: 2, done: 2, deviations: 0 })).toEqual([
      { status: "passed", count: 2, start: 0, percent: 100 },
      { status: "deviations", count: 0, start: 100, percent: 0 },
      { status: "remaining", count: 0, start: 100, percent: 0 },
    ]);
  });
});
