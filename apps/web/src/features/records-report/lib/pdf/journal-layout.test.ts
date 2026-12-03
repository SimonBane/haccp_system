import { describe, expect, it } from "vitest";
import type { JournalDocument } from "../journal-document";
import { journalTable } from "./adapters";
import { checklistDocument, gridDocument, logDocument, TEST_LABELS } from "./fixtures";
import { layoutTable } from "./fit";
import { pageBody } from "./geometry";
import { planJournal } from "./journal-layout";
import { measureText } from "./measure";
import { paginate } from "./paginate";

const plan = (document: JournalDocument) =>
  planJournal(journalTable(document, TEST_LABELS), {
    title: document.name,
    subtitle: "Месарница · 01.11.2026 – 30.11.2026",
    running: { name: document.name, context: "Месарница · 01.11.2026 – 30.11.2026" },
    signOff: true,
  });

const shape = (planned: ReturnType<typeof plan>) => [
  planned.layout.mode,
  planned.layout.orientation,
  planned.layout.m.size,
];

describe("planJournal", () => {
  it("prints a one-field grid in portrait", () => {
    const planned = plan(gridDocument({ times: 3, days: 12, blocks: 1 }));
    expect(shape(planned)).toEqual(["table", "portrait", 8.5]);
    expect(planned.pages).toHaveLength(1);
  });

  it("prints a six-field log in landscape", () => {
    expect(shape(plan(logDocument({ fields: 6, days: 10, rowsPerDay: 2 })))).toEqual([
      "table",
      "landscape",
      8.5,
    ]);
  });

  it("drops to 7.5pt for a twelve-field log", () => {
    expect(shape(plan(logDocument({ fields: 12, days: 5, rowsPerDay: 2, offset: 6 })))).toEqual([
      "table",
      "landscape",
      7.5,
    ]);
  });

  it("falls back to cards at the builder's limits", () => {
    const planned = plan(logDocument({ fields: 50, days: 2, rowsPerDay: 1, labelLength: 200 }));
    expect(planned.layout.mode).toBe("cards");
  });

  it("prefers portrait on a tie", () => {
    expect(shape(plan(logDocument({ fields: 2, days: 3, rowsPerDay: 1 })))).toEqual([
      "table",
      "portrait",
      8.5,
    ]);
  });

  it("takes the orientation with fewer pages", () => {
    const document = checklistDocument({ questions: 2, dates: 6, areas: 2, itemsPerArea: 6 });
    const planned = plan(document);
    const other = planned.layout.orientation === "portrait" ? "landscape" : "portrait";
    const alternative = layoutTable(journalTable(document, TEST_LABELS), other, 8.5);
    expect(alternative).not.toBeNull();
    const pages = paginate(alternative!, {
      titleH: planned.titleH,
      runningH: planned.runningH,
      signOff: true,
    });
    expect(planned.pages.length).toBeLessThanOrEqual(pages.length);
  });

  it("wraps a 200-character journal name in the title and the running line", () => {
    const name = "Дневник за входящ контрол ".repeat(10).slice(0, 200).trim();
    const planned = plan({ ...logDocument({ fields: 2, days: 40, rowsPerDay: 2 }), name });
    const width = pageBody(planned.layout.orientation).w;

    expect(planned.titleLines.length).toBeGreaterThan(1);
    for (const line of planned.titleLines) {
      expect(measureText(line, 18, 700)).toBeLessThanOrEqual(width);
    }
    expect(planned.running.length).toBeGreaterThan(1);
    for (const line of planned.running) {
      const last = line.at(-1)!;
      expect(last.x + measureText(last.text, last.size, last.weight)).toBeLessThanOrEqual(width);
    }
    expect(planned.runningH).toBeGreaterThan(20);
  });
});
