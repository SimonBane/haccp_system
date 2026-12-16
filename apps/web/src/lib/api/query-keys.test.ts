import { describe, expect, it } from "vitest";
import { isLocationScopedQueryKey, queryKeys } from "./query-keys";

describe("queryKeys", () => {
  it("scopes checks by location, under one invalidation root", () => {
    expect(queryKeys.checks("loc-a")).toEqual(["checks", "loc-a"]);
    expect(queryKeys.allChecks()).toEqual(["checks"]);
    expect(isLocationScopedQueryKey(queryKeys.checks("loc-a"))).toBe(true);
  });

  it("keeps organization-wide lists out of the location scope", () => {
    expect(isLocationScopedQueryKey(queryKeys.locations("org"))).toBe(false);
    expect(isLocationScopedQueryKey(queryKeys.employees("org"))).toBe(false);
  });
});
