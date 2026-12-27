import { afterEach, expect, it, vi } from "vitest";
import {
  currentInstant,
  instantToIso,
  isAfter,
  isBefore,
  toMilliseconds,
} from "./instant.js";

afterEach(() => vi.useRealTimers());

it("always writes three decimals and Z", () => {
  expect(instantToIso(Temporal.Instant.from("2026-12-26T06:00:00Z"))).toBe(
    "2026-12-26T06:00:00.000Z",
  );
  expect(
    instantToIso(Temporal.Instant.from("2026-12-26T08:00:00.1239+02:00")),
  ).toBe("2026-12-26T06:00:00.123Z");
});

it("cuts the database's microseconds, never rounding up", () => {
  const stored = Temporal.Instant.from("2026-12-26T06:00:00.123999Z");
  expect(
    toMilliseconds(stored).equals(
      Temporal.Instant.from("2026-12-26T06:00:00.123Z"),
    ),
  ).toBe(true);
});

it("reads the clock, fake or real, to the millisecond", () => {
  expect(currentInstant().epochNanoseconds % 1_000_000n).toBe(0n);
  vi.useFakeTimers({
    now: Temporal.Instant.from("2026-12-26T06:00:00.123Z").epochMilliseconds,
  });
  expect(instantToIso(currentInstant())).toBe("2026-12-26T06:00:00.123Z");
});

it("orders moments", () => {
  const early = Temporal.Instant.from("2026-12-26T06:00:00Z");
  const late = early.add({ milliseconds: 1 });
  expect([isBefore(early, late), isAfter(early, late)]).toEqual([true, false]);
  expect([isBefore(early, early), isAfter(early, early)]).toEqual([
    false,
    false,
  ]);
});
