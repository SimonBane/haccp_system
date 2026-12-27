import { expect } from "vitest";

const TYPES = ["Instant", "PlainDate", "PlainTime", "ZonedDateTime"].map(
  (name) => Temporal[name],
);

// Temporal values have no properties of their own, so `toMatchObject` calls any two of them equal.
expect.addEqualityTesters([
  (a, b) => {
    const type = TYPES.find((Type) => a instanceof Type || b instanceof Type);
    if (!type) return undefined;
    // `expect.any()` and its like are left to Vitest.
    if (a?.asymmetricMatch || b?.asymmetricMatch) return undefined;
    return a instanceof type && b instanceof type && a.equals(b);
  },
]);
