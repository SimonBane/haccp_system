import { pgTable } from "drizzle-orm/pg-core";
import { expect, it } from "vitest";
import { instant } from "./instant.js";

const { at } = pgTable("example", { at: instant("at") });

it("reads what Postgres sends, cut to the millisecond", () => {
  const moment = Temporal.Instant.from("2026-12-26T06:00:00.123Z");
  expect(at.mapFromDriverValue("2026-12-26 06:00:00.123999+00")).toEqual(
    moment,
  );
  expect(at.mapFromDriverValue("2026-12-26 11:45:00.123+05:45")).toEqual(
    moment,
  );
});

it("writes three decimals in UTC", () => {
  expect(
    at.mapToDriverValue(Temporal.Instant.from("2026-12-26T06:00:00Z")),
  ).toBe("2026-12-26T06:00:00.000Z");
});
