import {
  integer,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { checkRecords } from "./check-records.js";

/** One row per failed record, rewritten with it; the check's context and voided state stay on `check_records`. */
export const checkRecordDeviations = pgTable(
  "check_record_deviations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    checkRecordId: uuid("check_record_id")
      .notNull()
      .references(() => checkRecords.id, { onDelete: "cascade" }),
    note: text("note"),
  },
  (table) => [
    uniqueIndex("check_record_deviations_check_record_id_unique").on(
      table.checkRecordId,
    ),
  ],
).enableRLS();

/** One row per corrective answer chosen; the label is the check version's wording at the time. */
export const checkRecordDeviationAnswers = pgTable(
  "check_record_deviation_answers",
  {
    deviationId: uuid("deviation_id")
      .notNull()
      .references(() => checkRecordDeviations.id, { onDelete: "cascade" }),
    answerId: text("answer_id").notNull(),
    label: text("label").notNull(),
    position: integer("position").notNull(),
  },
  (table) => [primaryKey({ columns: [table.deviationId, table.answerId] })],
).enableRLS();

export type CheckRecordDeviation = typeof checkRecordDeviations.$inferSelect;
export type NewCheckRecordDeviation = typeof checkRecordDeviations.$inferInsert;
export type NewCheckRecordDeviationAnswer =
  typeof checkRecordDeviationAnswers.$inferInsert;
