import { customType } from "drizzle-orm/pg-core";

/**
 * `timestamptz`, cut to the millisecond the API sends: `now()` defaults carry finer digits.
 * Nothing from @haccp/shared here: drizzle-kit loads the schema without building it.
 */
export const instant = customType<{
  data: Temporal.Instant;
  driverData: string;
}>({
  dataType: () => "timestamp with time zone",
  toDriver: (value) => value.toString({ fractionalSecondDigits: 3 }),
  fromDriver: (value) =>
    Temporal.Instant.from(value).round({
      smallestUnit: "millisecond",
      roundingMode: "floor",
    }),
});
