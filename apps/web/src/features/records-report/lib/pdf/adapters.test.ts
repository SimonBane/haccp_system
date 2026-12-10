import { describe, expect, it } from "vitest";
import type { DeviationRow } from "../deviation-rows";
import type { JournalDocument } from "../journal-document";
import { deviationsTable, journalTable, shortName } from "./adapters";
import {
  checklistDocument,
  gridDocument,
  logDocument,
  TEST_LABELS,
} from "./fixtures";
import type { PdfRow, PdfTable } from "./table";

const rowsOf = (table: PdfTable): PdfRow[] =>
  table.sections.flatMap((section) =>
    section.items.filter((item): item is PdfRow => item.kind === "row"),
  );

function logRows(document: JournalDocument) {
  if (document.body.shape !== "log") throw new Error("not a log");
  return document.body.log.groups[0]!.days.flatMap((day) => day.rows);
}

describe("shortName", () => {
  it("shortens a recorder to initial and surname with non-breaking spaces", () => {
    expect(shortName("Борислав Константинов")).toBe("Б. Константинов");
    expect(shortName("Мария")).toBe("Мария");
    expect(shortName("Анна Мария Петрова")).toBe("А. Мария Петрова");
  });
});

describe("journalTable for a log", () => {
  it("maps a log to date, time, fields and by, without an action column", () => {
    const table = journalTable(
      logDocument({ fields: 3, days: 1, rowsPerDay: 2 }),
      TEST_LABELS,
    );
    expect(table.columns.map((column) => column.kind)).toEqual([
      "lead",
      "lead",
      "field",
      "field",
      "field",
      "lead",
    ]);
    expect(
      table.columns.some(
        (column) => column.header === TEST_LABELS.columns.correctiveAction,
      ),
    ).toBe(false);
    expect(rowsOf(table).map((row) => row.repeat ?? false)).toEqual([
      false,
      true,
    ]);
    expect(rowsOf(table)[0]!.cells.at(-1)).toEqual({ text: "И. Иванов" });
  });

  it("aligns readings right and carries the norms under their columns", () => {
    const table = journalTable(
      logDocument({ fields: 4, days: 1, rowsPerDay: 1 }),
      TEST_LABELS,
    );
    expect(table.columns[5]!.align).toBe("right");
    expect(table.sections[0]!.norms).toEqual([
      null,
      null,
      null,
      null,
      null,
      "≤ 4 °C",
      null,
    ]);
    expect(table.sections[0]!.heading).toBeNull();
  });

  it("prints a corrective action and a missing one as notes", () => {
    const document = logDocument({
      fields: 4,
      days: 1,
      rowsPerDay: 2,
      failEvery: 1,
    });
    logRows(document)[1]!.correctiveAction = null;
    const [first, second] = rowsOf(journalTable(document, TEST_LABELS));
    expect(first!.notes).toEqual([
      {
        kind: "action",
        label: TEST_LABELS.columns.correctiveAction,
        text: logRows(document)[0]!.correctiveAction,
      },
    ]);
    expect(second!.notes).toEqual([
      {
        kind: "action",
        label: TEST_LABELS.columns.correctiveAction,
        text: TEST_LABELS.noAction,
        tone: "fail",
      },
    ]);
    expect(first!.cells[5]).toEqual({ text: "2,5 °C", tone: "fail" });
  });

  it("moves a multiline text field out of the columns into a note", () => {
    const document = logDocument({
      fields: 3,
      days: 1,
      rowsPerDay: 3,
      answer: (field, row) =>
        field === 1 ? ["Смяна на ножа преди партидата.", "-", ""][row]! : "ок",
    });
    if (document.body.shape !== "log") throw new Error("not a log");
    document.body.log.columns[1]!.multiline = true;
    const table = journalTable(document, TEST_LABELS);
    const rows = rowsOf(table);

    expect(table.columns.map((column) => column.header)).not.toContain(
      document.body.log.columns[1]!.label,
    );
    expect(rows[0]!.cells).toHaveLength(table.columns.length);
    expect(rows[0]!.notes).toEqual([
      {
        kind: "answer",
        label: "Продукт",
        text: "Смяна на ножа преди партидата.",
      },
    ]);
    expect(rows[1]!.notes).toEqual([]);
    expect(rows[2]!.notes).toEqual([]);
  });

  it("tags missed and open log rows in the first field", () => {
    const document = logDocument({ fields: 3, days: 1, rowsPerDay: 2 });
    logRows(document)[0]!.status = "missed";
    logRows(document)[1]!.status = "open";
    const [missed, open] = rowsOf(journalTable(document, TEST_LABELS));
    expect(missed!.cells.slice(2, 5)).toEqual([
      { text: TEST_LABELS.status.missed, tone: "missed" },
      null,
      null,
    ]);
    expect(open!.cells[2]).toEqual({
      text: TEST_LABELS.status.open,
      tone: "open",
    });
  });

  it("strikes a voided row and marks it", () => {
    const document = logDocument({ fields: 2, days: 1, rowsPerDay: 1 });
    logRows(document)[0]!.status = "voided";
    const [row] = rowsOf(journalTable(document, TEST_LABELS));
    expect(row!.cells.slice(2, 4).map((cell) => cell?.tone)).toEqual([
      "struck",
      "struck",
    ]);
    expect(row!.notes).toEqual([
      {
        kind: "marker",
        label: null,
        text: TEST_LABELS.status.voided,
        tone: "muted",
      },
    ]);
  });

  it("adds the late suffix under the time", () => {
    const document = logDocument({ fields: 2, days: 1, rowsPerDay: 1 });
    logRows(document)[0]!.late = true;
    expect(rowsOf(journalTable(document, TEST_LABELS))[0]!.cells[1]).toEqual({
      text: "07:00",
      sub: TEST_LABELS.lateSuffix,
    });
  });

  it("names an unknown recorder", () => {
    const document = logDocument({ fields: 1, days: 1, rowsPerDay: 1 });
    logRows(document)[0]!.recordedBy = null;
    expect(
      rowsOf(journalTable(document, TEST_LABELS))[0]!.cells.at(-1),
    ).toEqual({
      text: TEST_LABELS.unknownUser,
    });
  });
});

describe("journalTable for a grid", () => {
  it("maps a grid to one column per time and lists each recorder once", () => {
    const document = gridDocument({ times: 3, days: 2, blocks: 1 });
    if (document.body.shape !== "grid") throw new Error("not a grid");
    document.body.grid.blocks[0]!.rows[0]!.recordedBy = [
      "Иван Иванов",
      "Илия Иванов",
      "Петър Петров",
    ];
    const table = journalTable(document, TEST_LABELS);

    expect(table.columns.map((column) => column.kind)).toEqual([
      "lead",
      "field",
      "field",
      "field",
      "lead",
    ]);
    expect(table.columns[1]!.align).toBe("right");
    expect(table.columns.at(-1)!.grows).toBe(true);
    expect(rowsOf(table)[0]!.cells.at(-1)).toEqual({
      text: "И. Иванов, П. Петров",
    });
    expect(table.sections[0]!.heading).toEqual({
      title: "Хладилна витрина за охладено месо №1",
      norm: "Норма ≤ 4 °C",
    });
  });

  it("leaves a time still open on a past day blank rather than calling it open", () => {
    const document = gridDocument({ times: 1, days: 1, blocks: 1 });
    if (document.body.shape !== "grid") throw new Error("not a grid");
    const row = document.body.grid.blocks[0]!.rows[0]!;
    row.cells[0] = { ...row.cells[0]!, text: "", open: true };
    const [mapped] = rowsOf(journalTable(document, TEST_LABELS));

    expect(mapped!.cells[1]).toBeNull();
  });

  it("leaves unanswered times blank, marks late ones and lists actions and voided times", () => {
    const document = gridDocument({ times: 3, days: 1, blocks: 1 });
    if (document.body.shape !== "grid") throw new Error("not a grid");
    const row = document.body.grid.blocks[0]!.rows[0]!;
    row.cells[0] = { ...row.cells[0]!, text: "", missed: true };
    row.cells[1] = { ...row.cells[1]!, late: true, fails: true };
    row.cells[2] = null;
    row.correctiveActions = [{ time: "09:25", text: null }];
    row.voidedTimes = ["11:50"];
    const [mapped] = rowsOf(journalTable(document, TEST_LABELS));

    expect(mapped!.cells.slice(1, 4)).toEqual([
      null,
      { text: "2,4 °C", tone: "fail", sub: TEST_LABELS.lateSuffix },
      null,
    ]);
    expect(mapped!.notes).toEqual([
      {
        kind: "action",
        label: `${TEST_LABELS.columns.correctiveAction} (09:25)`,
        text: TEST_LABELS.noAction,
        tone: "fail",
      },
      { kind: "marker", label: null, text: "11:50 анулирана", tone: "muted" },
    ]);
  });
});

describe("journalTable for a checklist", () => {
  it("maps a checklist with area rows, indents and a summary aside", () => {
    const table = journalTable(
      checklistDocument({ questions: 2, dates: 1, areas: 2, itemsPerArea: 2 }),
      TEST_LABELS,
    );
    const section = table.sections[0]!;

    expect(table.columns.map((column) => column.key)).toEqual([
      "item",
      "q0",
      "q1",
      "result",
      "by",
    ]);
    expect(table.noteIndent).toBe(16);
    expect(section.heading).toEqual({
      title: "01.11.2026 · 18:30",
      aside: "4 от 4",
    });
    expect(section.items.map((item) => item.kind)).toEqual([
      "sub",
      "row",
      "row",
      "sub",
      "row",
      "row",
    ]);
    const first = section.items[1] as PdfRow;
    expect(first.indent).toBe(10);
    expect(first.cells[0]).toEqual({ text: "Месомелачка" });
    expect(first.cells[3]).toEqual({
      text: TEST_LABELS.status.done,
      tone: "done",
    });
  });

  it("does not indent items outside an area", () => {
    const table = journalTable(
      checklistDocument({ questions: 1, dates: 1, areas: 0, itemsPerArea: 1 }),
      TEST_LABELS,
    );
    expect(table.sections[0]!.items.map((item) => item.kind)).toEqual(["row"]);
    expect((table.sections[0]!.items[0] as PdfRow).indent ?? 0).toBe(0);
  });

  it("dashes the answers of a missed check and fails a failed one", () => {
    const document = checklistDocument({
      questions: 2,
      dates: 1,
      areas: 0,
      itemsPerArea: 2,
    });
    if (document.body.shape !== "checklist") throw new Error("not a checklist");
    const [missed, failed] = document.body.checklist.sheets[0]!.groups[0]!.rows;
    missed!.status = "missed";
    failed!.status = "fail";
    failed!.cells[1] = { text: "Не", fails: true };
    failed!.correctiveAction = "Повторно измиване";
    const [first, second] = rowsOf(journalTable(document, TEST_LABELS));

    expect(first!.cells.slice(1, 4)).toEqual([
      { text: "—", tone: "muted" },
      { text: "—", tone: "muted" },
      { text: TEST_LABELS.status.missed, tone: "missed" },
    ]);
    expect(second!.cells.slice(2, 4)).toEqual([
      { text: "Не", tone: "fail" },
      { text: TEST_LABELS.status.fail, tone: "failed" },
    ]);
    expect(second!.notes[0]!.text).toBe("Повторно измиване");
  });
});

describe("deviationsTable", () => {
  const ROW: DeviationRow = {
    id: "d1",
    date: "02.11.2026",
    time: "13:00",
    title: "Температура на хладилни съоръжения",
    targetName: "Витрина 2",
    failed: [
      { label: "Температура", text: "6,8 °C", limit: "≤ 4 °C" },
      { label: "Вратата е затворена", text: "Не", limit: null },
    ],
    correctiveAction: null,
    recordedBy: "Мария Георгиева",
  };

  it("maps deviations with the action as a note", () => {
    const table = deviationsTable([ROW], TEST_LABELS);
    expect(table.title).toBe(TEST_LABELS.deviationsTitle);
    expect(table.columns.map((column) => column.header)).toEqual([
      "Дата",
      "Час",
      "Задача",
      "Какво",
      "Изпълнил",
    ]);
    const [row] = rowsOf(table);
    expect(row!.cells).toEqual([
      { text: "02.11.2026" },
      { text: "13:00" },
      { text: "Температура на хладилни съоръжения · Витрина 2" },
      {
        text: "Температура: 6,8 °C (граница ≤ 4 °C); Вратата е затворена: Не",
        tone: "fail",
      },
      { text: "М. Георгиева" },
    ]);
    expect(row!.notes).toEqual([
      {
        kind: "action",
        label: TEST_LABELS.columns.correctiveAction,
        text: TEST_LABELS.noAction,
        tone: "fail",
      },
    ]);
  });
});
