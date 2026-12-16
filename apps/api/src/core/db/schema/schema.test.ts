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

  it("keeps no key that ties a check to the organization alone", () => {
    const all = [
      "checks",
      "check_versions",
      "check_schedules",
      "check_occurrences",
      "check_records",
    ].flatMap(keyNames);

    for (const replaced of [
      "checks_organization_id_name_active_unique",
      "checks_id_organization_id_unique",
      "check_versions_check_organization_fk",
      "check_versions_id_organization_id_unique",
      "check_schedules_check_organization_fk",
      "check_occurrences_check_version_organization_fk",
      "check_records_check_version_organization_fk",
    ]) {
      expect(all).not.toContain(replaced);
    }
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
});
