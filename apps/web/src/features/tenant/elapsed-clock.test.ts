import { describe, expect, it } from "vitest";
import { elapsedClock } from "./elapsed-clock";

const at = (text: string) => Temporal.Instant.from(text);
const READ_AT = "2026-12-29T20:00:00Z";

describe("elapsedClock", () => {
  it.each([
    ["right", "2026-12-29T20:00:00Z", "2026-12-29T23:00:00Z"],
    ["a day ahead", "2026-12-30T20:00:00Z", "2026-12-30T23:00:00Z"],
    ["a day behind", "2026-12-28T20:00:00Z", "2026-12-28T23:00:00Z"],
  ])("adds three hours to a device clock that is %s", (_, openedAt, now) => {
    expect(elapsedClock(READ_AT, at(openedAt), at(now)).toString()).toBe(
      "2026-12-29T23:00:00Z",
    );
  });

  it("never goes back before the server's time", () => {
    expect(
      elapsedClock(
        READ_AT,
        at("2026-12-29T20:00:00Z"),
        at("2026-12-29T10:00:00Z"),
      ).toString(),
    ).toBe(READ_AT);
  });
});
