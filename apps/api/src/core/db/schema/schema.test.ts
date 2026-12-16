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
    expect(keyNames("forms")).toEqual(
      expect.arrayContaining([
        "forms_location_fk",
        "forms_id_location_id_unique",
        "forms_location_id_name_active_unique",
      ]),
    );
    expect(keyNames("form_versions")).toEqual(
      expect.arrayContaining([
        "form_versions_form_location_fk",
        "form_versions_id_location_id_unique",
      ]),
    );
    expect(keyNames("task_templates")).toContain(
      "task_templates_form_location_fk",
    );
    expect(keyNames("task_occurrences")).toContain(
      "task_occurrences_form_version_location_fk",
    );
    expect(keyNames("task_records")).toContain(
      "task_records_form_version_location_fk",
    );
  });

  it("keeps no key that ties a check to the organization alone", () => {
    const all = [
      "forms",
      "form_versions",
      "task_templates",
      "task_occurrences",
      "task_records",
    ].flatMap(keyNames);

    for (const replaced of [
      "forms_organization_id_name_active_unique",
      "forms_id_organization_id_unique",
      "form_versions_form_organization_fk",
      "form_versions_id_organization_id_unique",
      "task_templates_form_organization_fk",
      "task_occurrences_form_version_organization_fk",
      "task_records_form_version_organization_fk",
    ]) {
      expect(all).not.toContain(replaced);
    }
  });

  it.each([
    "forms",
    "form_versions",
    "task_templates",
    "task_occurrences",
    "task_records",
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
