import { useTable, type SortingState } from "@tanstack/react-table";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { withColumnFilter } from "./client-filters";
import { dataTableFeatures, type DataTableColumnDef } from "./table-features";

type Item = { name: string; openedAt: string };

const columns: DataTableColumnDef<Item>[] = [
  { accessorKey: "name", filterFn: "includesString" },
  { accessorKey: "openedAt" },
];

/** The names in the order the table shows them; rendering is only how a hook runs here. */
function namesOf(
  names: string[],
  state: { sorting?: SortingState; search?: string | string[] },
) {
  const data = names.map((name, index) => ({
    name,
    openedAt: `2026-01-0${names.length - index}T08:00:00.000Z`,
  }));
  let shown: string[] = [];

  function Probe() {
    const table = useTable({
      features: dataTableFeatures,
      columns,
      data,
      state: {
        sorting: state.sorting ?? [],
        columnFilters: withColumnFilter([], "name", state.search),
      },
    });
    shown = table.getRowModel().rows.map((row) => row.original.name);
    return null;
  }

  renderToString(createElement(Probe));
  return shown;
}

describe("dataTableFeatures", () => {
  it("sorts text without regard to case", () => {
    expect(
      namesOf(["витрина", "Склад", "Витрина Б", "камера"], {
        sorting: [{ id: "name", desc: false }],
      }),
    ).toEqual(["витрина", "Витрина Б", "камера", "Склад"]);
  });

  it("sorts numbered names in number order", () => {
    expect(
      namesOf(["Фризер 10", "Фризер 2", "Фризер 1"], {
        sorting: [{ id: "name", desc: false }],
      }),
    ).toEqual(["Фризер 1", "Фризер 2", "Фризер 10"]);
  });

  it("sorts moments, which arrive as ISO text", () => {
    expect(
      namesOf(["last", "middle", "first"], {
        sorting: [{ id: "openedAt", desc: false }],
      }),
    ).toEqual(["first", "middle", "last"]);
  });

  it("matches part of a value in any case, or one of several values", () => {
    const names = ["Главен обект", "Склад"];
    expect(namesOf(names, { search: "ГЛАВЕН" })).toEqual(["Главен обект"]);
    expect(namesOf(names, { search: ["Склад"] })).toEqual(["Склад"]);
  });
});
