import { type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

// Same format as scheduledTimeSchema in @haccp/shared; indexes sort these as text, so zero-padding is load-bearing.
const TIME_OF_DAY = "([01][0-9]|2[0-3]):[0-5][0-9]";

export function isTimeOfDay(column: AnyPgColumn): SQL {
  return sql`${column} ~ ${sql.raw(`'^${TIME_OF_DAY}$'`)}`;
}

/** Non-empty, with no NULL element: array_to_string turns NULLs into '?', which fails the pattern. */
export function isTimeOfDayList(column: AnyPgColumn): SQL {
  return sql`array_to_string(${column}, ',', '?') ~ ${sql.raw(`'^${TIME_OF_DAY}(,${TIME_OF_DAY})*$'`)}`;
}
