import { describe, expect, it } from "vitest";
import { isLocationScopedQueryKey, queryKeys } from "./query-keys";

describe("queryKeys", () => {
  it("scopes checks by location", () => {
    expect(queryKeys.checks("loc-a")).toEqual(["checks", "loc-a"]);
    expect(isLocationScopedQueryKey(queryKeys.checks("loc-a"))).toBe(true);
  });

  it("keeps organization-wide lists out of the location scope", () => {
    expect(isLocationScopedQueryKey(queryKeys.locations("org"))).toBe(false);
    expect(isLocationScopedQueryKey(queryKeys.employees("org"))).toBe(false);
  });
});
