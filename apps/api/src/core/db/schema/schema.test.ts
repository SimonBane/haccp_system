import { getTableColumns, getTableName, is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import * as schema from "./index.js";

// enableRLS() widens each table's type, so the PgTable guard needs a cast.
const tables = Object.values(schema).filter((value) =>
  is(value, PgTable),
) as unknown as PgTable[];

describe("schema", () => {
  it("stamps updated_at on every update that does not set it", () => {
    const withUpdatedAt = tables.filter(
      (table) => getTableColumns(table).updatedAt !== undefined,
    );

    expect(withUpdatedAt.map(getTableName)).toContain("targets");
    expect(
      withUpdatedAt
        .filter(
          (table) => getTableColumns(table).updatedAt.onUpdateFn === undefined,
        )
        .map(getTableName),
    ).toEqual([]);
  });

  /** Every foreign key, unique constraint and index name on a table. */
  function keyNames(tableName: string): string[] {
    const table = tables.find((entry) => getTableName(entry) === tableName);
    if (!table) throw new Error(`no table ${tableName}`);
    const config = getTableConfig(table);
    return [
      ...config.foreignKeys.map((key) => key.getName()),
      ...config.uniqueConstraints.map((key) => key.getName()),
      ...config.indexes.map((index) => index.config.name),
    ].filter((name): name is string => name !== undefined);
  }

  it("pins a check, its versions, schedules, occurrences and records to one location", () => {
    expect(keyNames("checks")).toEqual(
      expect.arrayContaining([
        "checks_location_fk",
        "checks_id_location_id_unique",
        "checks_location_id_name_active_unique",
      ]),
    );
    expect(keyNames("check_versions")).toEqual(
      expect.arrayContaining([
        "check_versions_check_location_fk",
        "check_versions_id_location_id_unique",
      ]),
    );
    expect(keyNames("check_schedules")).toContain(
      "check_schedules_check_location_fk",
    );
    expect(keyNames("check_occurrences")).toContain(
      "check_occurrences_check_version_location_fk",
    );
    expect(keyNames("check_records")).toContain(
      "check_records_check_version_location_fk",
    );
  });

  it.each([
    "checks",
    "check_versions",
    "check_schedules",
    "check_occurrences",
    "check_records",
  ])("%s reaches its organization through its location", (tableName) => {
    const table = tables.find((entry) => getTableName(entry) === tableName);
    if (!table) throw new Error(`no table ${tableName}`);
    const columns = Object.values(getTableColumns(table)).map(
      (column) => column.name,
    );

    expect(columns).toContain("location_id");
    expect(columns).not.toContain("organization_id");
    expect(keyNames(tableName).join(" ")).not.toContain("organization");
  });

  it("pins a reminder to its check's location and that location's organization", () => {
    expect(keyNames("reminders")).toEqual(
      expect.arrayContaining([
        "reminders_check_location_fk",
        "reminders_location_organization_fk",
        "reminders_check_id_offset_minutes_unique",
      ]),
    );
  });

  it("pins a notification to its recipient's and its location's organization", () => {
    expect(keyNames("notifications")).toEqual(
      expect.arrayContaining([
        "notifications_membership_organization_fk",
        "notifications_location_organization_fk",
        "notifications_membership_id_dedupe_key_unique",
        "notifications_membership_id_created_at_id_idx",
        "notifications_membership_id_unread_idx",
        "notifications_location_id_organization_id_idx",
      ]),
    );
  });

  it("keeps one row per browser, found by its owner", () => {
    expect(keyNames("push_subscriptions")).toEqual(
      expect.arrayContaining([
        "push_subscriptions_endpoint_unique",
        "push_subscriptions_user_id_idx",
      ]),
    );
  });

  it("keeps a person's working hours under their notification settings", () => {
    expect(keyNames("notification_settings")).toContain(
      "notification_settings_user_id_users_id_fk",
    );
    expect(keyNames("notification_working_hours")).toContain(
      "notification_working_hours_settings_fk",
    );
  });

  it("keeps one delivery per notification and device, found when it is due", () => {
    expect(keyNames("notification_deliveries")).toEqual(
      expect.arrayContaining([
        "notification_deliveries_notification_fk",
        "notification_deliveries_push_subscription_fk",
        "notification_deliveries_notification_id_subscription_id_unique",
        "notification_deliveries_push_subscription_id_idx",
        "notification_deliveries_next_attempt_at_waiting_idx",
      ]),
    );
  });
});
