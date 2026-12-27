import { expect, it } from "vitest";

it("tells two moments apart in every matcher", () => {
  const at = Temporal.Instant.from("2026-12-27T08:00:00Z");
  const later = at.add({ milliseconds: 1 });

  expect({ at }).toMatchObject({ at: at.add({ hours: 0 }) });
  expect({ at }).toMatchObject({ at: expect.any(Temporal.Instant) });
  expect({ at }).not.toMatchObject({ at: later });
  expect({ at }).not.toEqual({ at: later });
  expect({ at }).not.toEqual({ at: null });
});
