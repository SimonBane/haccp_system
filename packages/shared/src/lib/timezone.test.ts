import { describe, expect, it } from "vitest";
import { instantToIso } from "./instant.js";
import {
  ENTRY_FUTURE_TOLERANCE_MINUTES,
  isEntryInFuture,
  isValidTimeZone,
  wallClockToInstant,
  zonedDateString,
  zonedMinutesOfDay,
  zonedTimeString,
} from "./timezone.js";

/** Europe/Sofia: EET UTC+2 / EEST UTC+3; probes the date boundary and DST transitions. */
const SOFIA = "Europe/Sofia";

const iso = (instant: Temporal.Instant) => instantToIso(instant);

describe("zonedDateString", () => {
  it("reads the local calendar date, not the UTC one", () => {
    // 2026-03-10T22:30:00Z is 00:30 on the 11th in Sofia (UTC+2).
    expect(
      zonedDateString(Temporal.Instant.from("2026-03-10T22:30:00Z"), SOFIA),
    ).toBe("2026-03-11");
    expect(
      zonedDateString(Temporal.Instant.from("2026-03-10T22:30:00Z"), "UTC"),
    ).toBe("2026-03-10");
  });

  it("holds the date steady on either side of local midnight", () => {
    expect(
      zonedDateString(Temporal.Instant.from("2026-03-10T21:59:59Z"), SOFIA),
    ).toBe("2026-03-10");
    expect(
      zonedDateString(Temporal.Instant.from("2026-03-10T22:00:00Z"), SOFIA),
    ).toBe("2026-03-11");
  });

  it("zero-pads single-digit months and days", () => {
    expect(
      zonedDateString(Temporal.Instant.from("2026-01-05T12:00:00Z"), SOFIA),
    ).toBe("2026-01-05");
  });

  it("throws on a corrupt value rather than falling back to the runtime zone", () => {
    // A corrupt IANA id must fail loudly, not silently resolve against the host's local zone.
    expect(() =>
      zonedDateString(
        Temporal.Instant.from("2026-06-15T12:00:00Z"),
        "Not/AZone",
      ),
    ).toThrow();
  });
});

describe("isValidTimeZone", () => {
  it("accepts a real IANA identifier", () => {
    expect(isValidTimeZone(SOFIA)).toBe(true);
    expect(isValidTimeZone("UTC")).toBe(true);
  });

  it("rejects a garbage string", () => {
    expect(isValidTimeZone("Not/AZone")).toBe(false);
  });

  it("rejects an empty string", () => {
    expect(isValidTimeZone("")).toBe(false);
  });
});

describe("zonedMinutesOfDay", () => {
  it("converts to minutes since local midnight", () => {
    expect(
      zonedMinutesOfDay(Temporal.Instant.from("2026-01-15T05:00:00Z"), SOFIA),
    ).toBe(7 * 60);
    expect(
      zonedMinutesOfDay(Temporal.Instant.from("2026-01-15T22:00:00Z"), SOFIA),
    ).toBe(0);
  });

  it("stays inside 0-1439 across the day boundary", () => {
    expect(
      zonedMinutesOfDay(Temporal.Instant.from("2026-01-15T21:59:00Z"), SOFIA),
    ).toBe(23 * 60 + 59);
  });
});

describe("wallClockToInstant", () => {
  it.each([
    // Sofia: 03:00 jumps to 04:00 on 29 March, and 04:00 falls back to 03:00 on 25 October.
    ["Europe/Sofia", "2026-03-29", "02:59", "2026-03-29T00:59:00.000Z"],
    ["Europe/Sofia", "2026-03-29", "03:00", "2026-03-29T01:00:00.000Z"],
    ["Europe/Sofia", "2026-03-29", "03:30", "2026-03-29T01:30:00.000Z"],
    ["Europe/Sofia", "2026-03-29", "04:00", "2026-03-29T01:00:00.000Z"],
    ["Europe/Sofia", "2026-10-25", "02:59", "2026-10-24T23:59:00.000Z"],
    ["Europe/Sofia", "2026-10-25", "03:00", "2026-10-25T01:00:00.000Z"],
    ["Europe/Sofia", "2026-10-25", "03:30", "2026-10-25T01:30:00.000Z"],
    ["Europe/Sofia", "2026-10-25", "04:00", "2026-10-25T02:00:00.000Z"],
    ["Asia/Kathmandu", "2026-01-15", "12:00", "2026-01-15T06:15:00.000Z"],
    ["Europe/Sofia", "2028-02-29", "23:59", "2028-02-29T21:59:00.000Z"],
    // New York: 02:00 jumps to 03:00 on 8 March, and 02:00 falls back to 01:00 on 1 November.
    ["America/New_York", "2026-03-08", "02:30", "2026-03-08T07:30:00.000Z"],
    ["America/New_York", "2026-11-01", "01:30", "2026-11-01T06:30:00.000Z"],
  ])("in %s, %s %s is %s", (timeZone, date, time, expected) => {
    expect(iso(wallClockToInstant(date, time, timeZone))).toBe(expected);
  });

  it("resolves a winter wall clock at UTC+2", () => {
    expect(instantToIso(wallClockToInstant("2026-01-15", "07:00", SOFIA))).toBe(
      "2026-01-15T05:00:00.000Z",
    );
  });

  it("resolves a summer wall clock at UTC+3", () => {
    expect(instantToIso(wallClockToInstant("2026-07-15", "07:00", SOFIA))).toBe(
      "2026-07-15T04:00:00.000Z",
    );
  });

  it("round-trips with zonedDateString and zonedMinutesOfDay", () => {
    for (const [date, time] of [
      ["2026-01-15", "07:00"],
      ["2026-07-15", "23:30"],
      ["2026-03-29", "12:00"],
      ["2026-10-25", "12:00"],
    ] as const) {
      const instant = wallClockToInstant(date, time, SOFIA);
      expect(zonedDateString(instant, SOFIA)).toBe(date);
      expect(zonedMinutesOfDay(instant, SOFIA)).toBe(
        Number(time.slice(0, 2)) * 60 + Number(time.slice(3)),
      );
    }
  });

  it("resolves the day before a spring-forward without drifting", () => {
    expect(instantToIso(wallClockToInstant("2026-03-28", "07:00", SOFIA))).toBe(
      "2026-03-28T05:00:00.000Z",
    );
  });

  it("resolves the day after a spring-forward at the new offset", () => {
    expect(instantToIso(wallClockToInstant("2026-03-30", "07:00", SOFIA))).toBe(
      "2026-03-30T04:00:00.000Z",
    );
  });

  it("resolves a time inside the spring-forward gap to just after the jump", () => {
    // DST spring-forward hole: 03:00–03:59 does not exist; must not throw or drift a day.
    const instant = wallClockToInstant("2026-03-29", "03:30", SOFIA);
    expect(Number.isNaN(instant.epochMilliseconds)).toBe(false);
    expect(zonedDateString(instant, SOFIA)).toBe("2026-03-29");
  });

  it("resolves a repeated autumn wall clock to a real instant on the same day", () => {
    // 03:00-03:59 local happens twice on 2026-10-25 in Sofia.
    const instant = wallClockToInstant("2026-10-25", "03:30", SOFIA);
    expect(Number.isNaN(instant.epochMilliseconds)).toBe(false);
    expect(zonedDateString(instant, SOFIA)).toBe("2026-10-25");
  });

  it("is monotonic across a day of scheduled times", () => {
    const times = ["00:00", "06:00", "12:00", "18:00", "23:59"];
    const instants = times.map(
      (t) => wallClockToInstant("2026-03-29", t, SOFIA).epochMilliseconds,
    );
    for (let i = 1; i < instants.length; i += 1) {
      expect(instants[i]).toBeGreaterThan(instants[i - 1]);
    }
  });
});

describe("zonedTimeString", () => {
  it("reads the local wall-clock time", () => {
    // 2026-03-10T22:30:00Z is 00:30 on the 11th in Sofia (UTC+2).
    expect(
      zonedTimeString(Temporal.Instant.from("2026-03-10T22:30:00Z"), SOFIA),
    ).toBe("00:30");
  });
});

describe("isEntryInFuture", () => {
  // 12:00 in Sofia (UTC+2).
  const now = Temporal.Instant.from("2026-03-10T10:00:00Z");

  it("allows a past or current entry", () => {
    expect(isEntryInFuture("2026-03-10", "11:30", now, SOFIA)).toBe(false);
    expect(isEntryInFuture("2026-03-10", "12:00", now, SOFIA)).toBe(false);
  });

  it("allows a device clock slightly ahead", () => {
    expect(
      isEntryInFuture(
        "2026-03-10",
        `12:${String(ENTRY_FUTURE_TOLERANCE_MINUTES).padStart(2, "0")}`,
        now,
        SOFIA,
      ),
    ).toBe(false);
  });

  it("refuses an entry beyond the tolerance", () => {
    expect(isEntryInFuture("2026-03-10", "12:30", now, SOFIA)).toBe(true);
    expect(isEntryInFuture("2026-03-11", "00:00", now, SOFIA)).toBe(true);
  });
});
