import {
  integer,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { taskRecords } from "./task-records.js";

/** One row per failed record, rewritten with it; the check's context and voided state stay on `task_records`. */
export const taskRecordDeviations = pgTable(
  "task_record_deviations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    taskRecordId: uuid("task_record_id")
      .notNull()
      .references(() => taskRecords.id, { onDelete: "cascade" }),
    note: text("note"),
  },
  (table) => [
    uniqueIndex("task_record_deviations_task_record_id_unique").on(
      table.taskRecordId,
    ),
  ],
).enableRLS();

/** One row per corrective answer chosen; the label is the form version's wording at the time. */
export const taskRecordDeviationAnswers = pgTable(
  "task_record_deviation_answers",
  {
    deviationId: uuid("deviation_id")
      .notNull()
      .references(() => taskRecordDeviations.id, { onDelete: "cascade" }),
    answerId: text("answer_id").notNull(),
    label: text("label").notNull(),
    position: integer("position").notNull(),
  },
  (table) => [primaryKey({ columns: [table.deviationId, table.answerId] })],
).enableRLS();

export type TaskRecordDeviation = typeof taskRecordDeviations.$inferSelect;
export type NewTaskRecordDeviation = typeof taskRecordDeviations.$inferInsert;
export type NewTaskRecordDeviationAnswer =
  typeof taskRecordDeviationAnswers.$inferInsert;
