import { describe, expect, it } from "vitest";
import { isLocationScopedQueryKey, queryKeys } from "./query-keys";

const ORGANIZATION_KEYS = ["locations", "employees", "notifications"];

describe("queryKeys", () => {
  // A key without its scope serves the previous tenant's rows after a switch.
  it.each(Object.entries(queryKeys))("%s carries its scope", (name, build) => {
    const key = (build as (...args: string[]) => readonly unknown[])(
      "scope-id",
      "second",
      "third",
    );

    expect(key[1]).toBe("scope-id");
    expect(isLocationScopedQueryKey(key)).toBe(
      !ORGANIZATION_KEYS.includes(name),
    );
  });

  // The cache survives signing out, and a shared tablet's next person is often in the same organization.
  it("keeps one person's notifications apart from another's", () => {
    expect(queryKeys.notifications("org", "ada")).not.toEqual(
      queryKeys.notifications("org", "grace"),
    );
  });
});
