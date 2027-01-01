import {
  boolean,
  foreignKey,
  index,
  numeric,
  pgTable,
  primaryKey,
  text,
  uuid,
} from "drizzle-orm/pg-core";
import { checkRecords } from "./check-records.js";
import { instant } from "./instant.js";
import { targets } from "./targets.js";

/** A typed copy of each measurement answer in `check_records.values`, rewritten with it, for trend queries. */
export const checkRecordReadings = pgTable(
  "check_record_readings",
  {
    checkRecordId: uuid("check_record_id").notNull(),
    fieldId: text("field_id").notNull(),
    locationId: uuid("location_id").notNull(),
    targetId: uuid("target_id"),
    /** A `MEASUREMENT_PARAMETERS` id, which fixes the unit; field ids alone do not say what was measured. */
    parameter: text("parameter").notNull(),
    value: numeric("value", { precision: 12, scale: 4 }).notNull(),
    minValue: numeric("min_value", { precision: 12, scale: 4 }),
    maxValue: numeric("max_value", { precision: 12, scale: 4 }),
    fails: boolean("fails").notNull(),
    recordedAt: instant("recorded_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.checkRecordId, table.fieldId] }),
    index("check_record_readings_target_field_recorded_at_idx").on(
      table.targetId,
      table.fieldId,
      table.recordedAt,
    ),
    // Pins the reading to its record's location; the PK's check_record_id prefix indexes it.
    foreignKey({
      name: "check_record_readings_record_location_fk",
      columns: [table.checkRecordId, table.locationId],
      foreignColumns: [checkRecords.id, checkRecords.locationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "check_record_readings_target_location_fk",
      columns: [table.targetId, table.locationId],
      foreignColumns: [targets.id, targets.locationId],
    }).onDelete("restrict"),
  ],
).enableRLS();

export type CheckRecordReading = typeof checkRecordReadings.$inferSelect;
export type NewCheckRecordReading = typeof checkRecordReadings.$inferInsert;
