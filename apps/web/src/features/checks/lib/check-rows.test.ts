import type { FormListItem, TaskTemplateResponse } from "@haccp/shared";
import { describe, expect, it } from "vitest";
import { checkMode, toCheckRows } from "./check-rows";
import { checkPath, parseCheckTab, scheduleEditPath } from "./paths";

function form(id: string, overrides: Partial<FormListItem> = {}): FormListItem {
  return {
    id,
    onDemand: false,
    templateCount: 0,
    ...overrides,
  } as FormListItem;
}

function schedule(id: string, formId: string): TaskTemplateResponse {
  return { id, formId } as TaskTemplateResponse;
}

describe("checkMode", () => {
  it("is on demand whatever the schedules, else scheduled only with one", () => {
    expect(checkMode({ onDemand: true }, 0)).toBe("on_demand");
    expect(checkMode({ onDemand: false }, 2)).toBe("scheduled");
    expect(checkMode({ onDemand: false }, 0)).toBe("unscheduled");
  });
});

describe("toCheckRows", () => {
  it("gives each form its own schedules, several included, in the forms' order", () => {
    const rows = toCheckRows(
      [form("fridge", { templateCount: 2 }), form("cleaning")],
      [schedule("s1", "fridge"), schedule("s2", "fridge")],
    );

    expect(
      rows.map((row) => [
        row.form.id,
        row.schedules.map((s) => s.id),
        row.mode,
      ]),
    ).toEqual([
      ["fridge", ["s1", "s2"], "scheduled"],
      ["cleaning", [], "unscheduled"],
    ]);
  });

  it("counts the schedules at other locations from the org-wide total", () => {
    const [row] = toCheckRows(
      [form("fridge", { templateCount: 3 })],
      [schedule("s1", "fridge")],
    );

    expect(row?.elsewhereCount).toBe(2);
    expect(row?.mode).toBe("scheduled");
  });

  it("leaves out schedules of forms not in the list", () => {
    const rows = toCheckRows([form("fridge")], [schedule("s1", "archived")]);

    expect(rows[0]?.schedules).toEqual([]);
  });
});

describe("check paths", () => {
  it("keeps the build tab out of the URL and reads unknown tabs as build", () => {
    expect(checkPath("f1")).toBe("/dashboard/checks/f1");
    expect(checkPath("f1", "build")).toBe("/dashboard/checks/f1");
    expect(checkPath("f1", "schedule")).toBe(
      "/dashboard/checks/f1?tab=schedule",
    );
    expect(parseCheckTab("schedule")).toBe("schedule");
    expect(parseCheckTab(["schedule"])).toBe("build");
    expect(parseCheckTab(undefined)).toBe("build");
  });

  it("opens a schedule's editor on its check", () => {
    expect(scheduleEditPath("f1", "s1")).toBe(
      "/dashboard/checks/f1?tab=schedule&schedule=s1",
    );
  });
});
