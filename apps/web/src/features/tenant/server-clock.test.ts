import { describe, expect, it } from "vitest";
import { createServerClock } from "./server-clock";

const at = (text: string) => Temporal.Instant.from(text);
const READ_AT = "2026-12-29T20:00:00Z";

describe("createServerClock", () => {
  it.each([
    ["right", "2026-12-29T20:00:00Z", "2026-12-29T23:00:00Z"],
    ["a day ahead", "2026-12-30T20:00:00Z", "2026-12-30T23:00:00Z"],
    ["a day behind", "2026-12-28T20:00:00Z", "2026-12-28T23:00:00Z"],
  ])("gives the server's time on a device that is %s", (_, openedAt, now) => {
    const clock = createServerClock();
    clock.note(READ_AT, at(openedAt));

    expect(clock.now(at(now)).toString()).toBe("2026-12-29T23:00:00Z");
  });

  it("is not set back by a page that was read long before it is shown", () => {
    const clock = createServerClock();
    clock.note(READ_AT, at(READ_AT));
    clock.note(READ_AT, at("2026-12-30T06:00:00Z"));

    expect(clock.now(at("2026-12-30T06:00:00Z")).toString()).toBe(
      "2026-12-30T06:00:00Z",
    );
  });

  it("catches up when a page arrived late", () => {
    const clock = createServerClock();
    clock.note(READ_AT, at("2026-12-29T20:00:05Z"));
    clock.note("2026-12-29T20:10:00Z", at("2026-12-29T20:10:00Z"));

    expect(clock.now(at("2026-12-29T20:11:00Z")).toString()).toBe(
      "2026-12-29T20:11:00Z",
    );
  });

  it("follows a device clock that is put right while the app is open", () => {
    const clock = createServerClock();
    clock.note(READ_AT, at("2026-12-28T20:00:00Z"));
    clock.note("2026-12-29T20:10:00Z", at("2026-12-29T20:10:01Z"));
    // The screen that stays open keeps noting its own, older read.
    clock.note(READ_AT, at("2026-12-29T20:11:00Z"));

    expect(clock.now(at("2026-12-29T20:11:00Z")).toString()).toBe(
      "2026-12-29T20:10:59Z",
    );
  });

  it("is not set back by a newer page that was loaded ahead", () => {
    const clock = createServerClock();
    clock.note(READ_AT, at(READ_AT));
    clock.note("2026-12-29T20:01:00Z", at("2026-12-29T20:06:00Z"));

    expect(clock.now(at("2026-12-29T20:06:00Z")).toString()).toBe(
      "2026-12-29T20:06:00Z",
    );
  });
});
