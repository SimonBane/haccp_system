import { describe, expect, it } from "vitest";
import { journalTable } from "./adapters";
import {
  fitColumns,
  layoutNote,
  layoutTable,
  spillOversized,
  type LaidNote,
  type LaidRow,
} from "./fit";
import {
  checklistDocument,
  gridDocument,
  logDocument,
  TEST_LABELS,
} from "./fixtures";
import { NOTE, metrics, pageBody } from "./geometry";
import { measureText } from "./measure";
import type { PdfTable } from "./table";

const rowsOf = (layout: { sections: { items: { kind: string }[] }[] }) =>
  layout.sections.flatMap((section) =>
    section.items.filter((item): item is LaidRow => item.kind === "row"),
  );

describe("fitColumns", () => {
  it("gives short columns their content width and the rest to fields", () => {
    const table = journalTable(
      logDocument({ fields: 2, days: 3, rowsPerDay: 1 }),
      TEST_LABELS,
    );
    const widths = fitColumns(
      table,
      pageBody("portrait").w - 1.5,
      metrics(8.5),
    )!;
    expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(
      pageBody("portrait").w - 1.5,
      3,
    );
    expect(widths[2]).toBeGreaterThan(widths[1]!);
    expect(widths[1]).toBeLessThan(45);
  });

  it("returns null when the minimums cannot fit", () => {
    const table = journalTable(
      logDocument({ fields: 50, days: 1, rowsPerDay: 1, labelLength: 200 }),
      TEST_LABELS,
    );
    expect(fitColumns(table, pageBody("landscape").w, metrics(7.5))).toBeNull();
  });
});

describe("layoutTable", () => {
  it("never wraps a cell line wider than its column", () => {
    const layout = layoutTable(
      journalTable(
        logDocument({ fields: 6, days: 5, rowsPerDay: 3 }),
        TEST_LABELS,
      ),
      "landscape",
      8.5,
    )!;
    for (const row of rowsOf(layout)) {
      row.cells.forEach((cell, c) =>
        cell?.lines.forEach((line) =>
          expect(measureText(line, 8.5, cell.weight)).toBeLessThanOrEqual(
            layout.widths[c]! - 2 * layout.m.padX,
          ),
        ),
      );
    }
  });

  it("rejects a layout whose headers need more than three lines", () => {
    const table = journalTable(
      logDocument({ fields: 6, days: 1, rowsPerDay: 1, labelLength: 200 }),
      TEST_LABELS,
    );
    expect(
      fitColumns(table, pageBody("landscape").w, metrics(8.5)),
    ).not.toBeNull();
    expect(layoutTable(table, "landscape", 8.5)).toBeNull();
  });

  it("rejects a layout where over 10% of rows exceed three lines", () => {
    const table = journalTable(
      logDocument({
        fields: 6,
        days: 5,
        rowsPerDay: 2,
        answer: () => "Свински бут без кост, охладен, вакуум",
      }),
      TEST_LABELS,
    );
    expect(layoutTable(table, "portrait", 8.5)).toBeNull();
    expect(layoutTable(table, "landscape", 8.5)).not.toBeNull();
  });

  it("spills an oversized cell into a note", () => {
    const long = "Месото е прието с охладена температура "
      .repeat(52)
      .slice(0, 2000)
      .trim();
    const document = logDocument({
      fields: 3,
      days: 1,
      rowsPerDay: 1,
      answer: (field) => (field === 1 ? long : "ок"),
    });
    const layout = layoutTable(
      journalTable(document, TEST_LABELS),
      "portrait",
      8.5,
    )!;
    const [row] = rowsOf(layout);

    expect(row!.cells[3]!.lines).toEqual(["↓"]);
    expect(row!.notes[0]!.label).toBe("Продукт");
    expect(row!.notes[0]!.lines.join(" ")).toBe(long);
    expect(row!.h).toBeGreaterThan(row!.cellsH);
  });

  it("keeps a spilled cell's note before the corrective action", () => {
    const long = "дума ".repeat(400).trim();
    const document = logDocument({
      fields: 2,
      days: 1,
      rowsPerDay: 1,
      failEvery: 1,
      answer: (field) => (field === 0 ? long : "ок"),
    });
    const [row] = spillOversized(journalTable(document, TEST_LABELS), 8.5)
      .sections[0]!.items;
    expect(row!.kind === "row" && row.notes.map((note) => note.kind)).toEqual([
      "answer",
      "action",
    ]);
  });

  it("labels each norm under its own column title, leaving the date column empty", () => {
    const layout = layoutTable(
      journalTable(
        logDocument({ fields: 4, days: 1, rowsPerDay: 1 }),
        TEST_LABELS,
      ),
      "landscape",
      8.5,
    )!;
    const normLines = layout.sections[0]!.normLines!;
    expect(normLines[0]).toEqual([]);
    expect(normLines[5]!.join(" ")).toBe(`${TEST_LABELS.norm} ≤ 4 °C`);
    normLines.forEach((lines, c) => {
      for (const line of lines) {
        expect(measureText(line, layout.m.head, 600)).toBeLessThanOrEqual(
          layout.widths[c]! - 2 * layout.m.padX,
        );
      }
    });
  });

  it("moves an over-long norm to a note opening the section", () => {
    const table: PdfTable = journalTable(
      logDocument({ fields: 4, days: 1, rowsPerDay: 1 }),
      TEST_LABELS,
    );
    const options = Array.from(
      { length: 30 },
      (_, index) => `Отговаря на изискванията ${index + 1}`,
    );
    table.sections[0]!.norms![5] = options.join(", ");
    const spilled = spillOversized(table, 8.5);
    expect(spilled.sections[0]!.norms![5]).toBeNull();

    const layout = layoutTable(table, "landscape", 8.5)!;
    const entry = layout.sections[0]!.items[0] as LaidRow;
    const note = entry.notes[0]!;
    expect(entry.fullWidth).toBe(true);
    expect(note.label).toBe(TEST_LABELS.norm);
    expect(note.lines.join(" ")).toBe(
      `Температура при приемане: ${options.join(", ")}`,
    );
  });

  it("wraps a long heading and grows it, reserving room for the continued label", () => {
    const document = gridDocument({ times: 3, days: 2, blocks: 1 });
    if (document.body.shape !== "grid") throw new Error("not a grid");
    document.body.grid.blocks[0]!.targetName =
      "Хладилна витрина за охладено месо и колбаси ".repeat(4).trim();
    const layout = layoutTable(
      journalTable(document, TEST_LABELS),
      "portrait",
      8.5,
    )!;
    const section = layout.sections[0]!;

    expect(section.headingLines.length).toBeGreaterThan(1);
    expect(section.headingH).toBeGreaterThan(24);
    const roles = section.headingLines.flat().map((segment) => segment.role);
    expect(roles).toContain("norm");
    expect(roles.at(-1)).toBe("continued");
    for (const line of section.headingLines) {
      const last = line.at(-1)!;
      expect(
        last.x + measureText(last.text, last.size, last.weight),
      ).toBeLessThanOrEqual(pageBody("portrait").w - 1.5 - 12);
    }
  });

  it("keeps a short heading at one line", () => {
    const layout = layoutTable(
      journalTable(gridDocument({ times: 3, days: 2, blocks: 1 }), TEST_LABELS),
      "portrait",
      8.5,
    )!;
    expect(layout.sections[0]!.headingLines).toHaveLength(1);
    expect(layout.sections[0]!.headingH).toBeCloseTo(24, 5);
  });

  it("indents notes to the first data column", () => {
    const log = layoutTable(
      journalTable(
        logDocument({ fields: 3, days: 1, rowsPerDay: 1 }),
        TEST_LABELS,
      ),
      "portrait",
      8.5,
    )!;
    expect(log.noteIndent).toBe(log.widths[0]);
    const checklist = layoutTable(
      journalTable(
        checklistDocument({
          questions: 2,
          dates: 1,
          areas: 1,
          itemsPerArea: 2,
        }),
        TEST_LABELS,
      ),
      "portrait",
      8.5,
    )!;
    expect(checklist.noteIndent).toBe(16);
  });

  it("makes an area row one line tall and a row as tall as its tallest cell", () => {
    const layout = layoutTable(
      journalTable(
        checklistDocument({
          questions: 2,
          dates: 1,
          areas: 1,
          itemsPerArea: 1,
        }),
        TEST_LABELS,
      ),
      "portrait",
      8.5,
    )!;
    const [sub, row] = layout.sections[0]!.items;
    const m = layout.m;
    expect(sub!.h).toBeCloseTo(m.lineH + 7, 5);
    expect(row!.h).toBeCloseTo(m.lineH + 2 * m.padY + 1, 5);
  });

  it("wraps a long area name and grows its row", () => {
    const document = checklistDocument({
      questions: 2,
      dates: 1,
      areas: 1,
      itemsPerArea: 1,
    });
    if (document.body.shape !== "checklist") throw new Error("not a checklist");
    document.body.checklist.sheets[0]!.groups[0]!.area =
      "ЗАЛА ЗА РАЗФАСОВКА И ОПАКОВАНЕ НА ОХЛАДЕНО МЕСО "
        .repeat(3)
        .slice(0, 100);
    const layout = layoutTable(
      journalTable(document, TEST_LABELS),
      "portrait",
      8.5,
    )!;
    const sub = layout.sections[0]!.items[0]!;
    if (sub.kind !== "sub") throw new Error("not an area row");

    expect(sub.lines.length).toBeGreaterThan(1);
    for (const line of sub.lines) {
      expect(measureText(line, layout.m.size, 700)).toBeLessThanOrEqual(
        pageBody("portrait").w - 1.5 - 2 * layout.m.padX,
      );
    }
    expect(sub.h).toBeCloseTo(sub.lines.length * layout.m.lineH + 7, 5);
  });

  it("keeps a long norm out of the repeated header, as the section's first note", () => {
    const document = logDocument({ fields: 3, days: 2, rowsPerDay: 1 });
    if (document.body.shape !== "log") throw new Error("not a log");
    const options = Array.from({ length: 29 }, (_, index) =>
      `Вариант ${index + 1} `.repeat(12),
    ).join(", ");
    document.body.log.groups[0]!.norms = [options, options, null];
    const layout = layoutTable(
      journalTable(document, TEST_LABELS),
      "landscape",
      8.5,
    )!;
    const section = layout.sections[0]!;
    const first = section.items[0]!;

    expect(section.headerH).toBeLessThan(80);
    expect(first.kind === "row" && first.fullWidth).toBe(true);
    expect(first.kind === "row" && first.notes[0]!.label).toBe(
      TEST_LABELS.norm,
    );
  });
});

describe("layoutNote", () => {
  const m = metrics(8.5);
  const drawnWidths = (note: LaidNote) =>
    note.lines.map(
      (line, index) =>
        (index === 0 && note.label
          ? measureText(`${note.label}: `, m.note, 600)
          : 0) + measureText(line, m.note, index < note.labelLines ? 600 : 400),
    );

  it("wraps a label wider than its note onto lines of its own", () => {
    const label =
      "Състояние на опаковката и транспортното средство при приемане на суровината "
        .repeat(2)
        .trim();
    const width = 433 + NOTE.rule + 2 * NOTE.padX;
    const note = layoutNote(
      { kind: "answer", label, text: "Отговаря на изискванията" },
      width,
      m,
    );

    expect(note.labelLines).toBeGreaterThan(1);
    for (const each of drawnWidths(note)) expect(each).toBeLessThanOrEqual(433);
    expect(note.lines.slice(note.labelLines).join(" ")).toBe(
      "Отговаря на изискванията",
    );
  });

  it("keeps a short label inline before the text", () => {
    const note = layoutNote(
      { kind: "answer", label: "Продукт", text: "Свински бут" },
      300,
      m,
    );
    expect(note.labelLines).toBe(0);
    expect(note.lines).toEqual(["Свински бут"]);
  });
});
