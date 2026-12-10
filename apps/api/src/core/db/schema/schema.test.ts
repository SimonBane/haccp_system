import { getTableColumns, getTableName, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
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
          (table) => getTableColumns(table).updatedAt!.onUpdateFn === undefined,
        )
        .map(getTableName),
    ).toEqual([]);
  });
});
