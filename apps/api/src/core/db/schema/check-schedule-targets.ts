import {
  foreignKey,
  index,
  pgTable,
  primaryKey,
  uuid,
} from "drizzle-orm/pg-core";
import { targets } from "./targets.js";
import { checkSchedules } from "./check-schedules.js";

export const checkScheduleTargets = pgTable(
  "check_schedule_targets",
  {
    checkScheduleId: uuid("check_schedule_id").notNull(),
    targetId: uuid("target_id").notNull(),
    locationId: uuid("location_id").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.checkScheduleId, table.targetId] }),
    index("check_schedule_targets_target_id_idx").on(table.targetId),
    // Composite keys pin the schedule and the target to the same location.
    foreignKey({
      name: "check_schedule_targets_schedule_location_fk",
      columns: [table.checkScheduleId, table.locationId],
      foreignColumns: [checkSchedules.id, checkSchedules.locationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "check_schedule_targets_target_location_fk",
      columns: [table.targetId, table.locationId],
      foreignColumns: [targets.id, targets.locationId],
    }).onDelete("restrict"),
  ],
).enableRLS();

export type CheckScheduleTarget = typeof checkScheduleTargets.$inferSelect;
export type NewCheckScheduleTarget = typeof checkScheduleTargets.$inferInsert;
