import { describe, expect, it } from "vitest";
import type { JournalDocument } from "../journal-document";
import { journalTable } from "./adapters";
import {
  checklistDocument,
  gridDocument,
  logDocument,
  TEST_LABELS,
} from "./fixtures";
import { layoutTable } from "./fit";
import { FRAME, SECTION_GAP, SIGN_OFF_H, pageBody } from "./geometry";
import { planJournal, type PlannedJournal } from "./journal-layout";
import { measureText } from "./measure";
import { paginate, type PageBlock } from "./paginate";

const plan = (document: JournalDocument, title = document.name) =>
  planJournal(journalTable(document, TEST_LABELS), {
    title,
    subtitle: "Месарница · 01.11.2026 – 30.11.2026",
    running: {
      name: document.name,
      context: "Месарница · 01.11.2026 – 30.11.2026",
    },
    signOff: true,
  });

/** What the renderer draws for a page: every block at its planned height. */
function drawn(page: PageBlock[], planned: PlannedJournal): number {
  return page.reduce((sum, block) => {
    if (block.type === "title") return sum + planned.titleH;
    if (block.type === "running") return sum + planned.runningH;
    if (block.type === "signOff") return sum + SIGN_OFF_H;
    if (block.type === "fragment") {
      const { section, items } = block;
      return (
        sum +
        2 * FRAME +
        section.headingH +
        section.headerH +
        items.reduce((t, i) => t + i.h, 0)
      );
    }
    return sum + SECTION_GAP;
  }, 0);
}

const overfull = (planned: PlannedJournal) =>
  planned.pages.flatMap((page, index) =>
    drawn(page, planned) > pageBody(planned.layout.orientation).h - 2 + 1e-6
      ? [index + 1]
      : [],
  );

const text = (length: number) =>
  "Партидата е приета след допълнителна проверка "
    .repeat(60)
    .slice(0, length)
    .trim();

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
    expect(
      shape(plan(logDocument({ fields: 6, days: 10, rowsPerDay: 2 }))),
    ).toEqual(["table", "landscape", 8.5]);
  });

  it("drops to 7.5pt for a twelve-field log", () => {
    expect(
      shape(
        plan(logDocument({ fields: 12, days: 5, rowsPerDay: 2, offset: 6 })),
      ),
    ).toEqual(["table", "landscape", 7.5]);
  });

  it("falls back to cards at the builder's limits", () => {
    const planned = plan(
      logDocument({ fields: 50, days: 2, rowsPerDay: 1, labelLength: 200 }),
    );
    expect(planned.layout.mode).toBe("cards");
  });

  it("prefers portrait on a tie", () => {
    expect(
      shape(plan(logDocument({ fields: 2, days: 3, rowsPerDay: 1 }))),
    ).toEqual(["table", "portrait", 8.5]);
  });

  it("takes the orientation with fewer pages", () => {
    const document = checklistDocument({
      questions: 2,
      dates: 6,
      areas: 2,
      itemsPerArea: 6,
    });
    const planned = plan(document);
    const other =
      planned.layout.orientation === "portrait" ? "landscape" : "portrait";
    const alternative = layoutTable(
      journalTable(document, TEST_LABELS),
      other,
      8.5,
    );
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
    const planned = plan({
      ...logDocument({ fields: 2, days: 40, rowsPerDay: 2 }),
      name,
    });
    const width = pageBody(planned.layout.orientation).w;

    expect(planned.titleLines.length).toBeGreaterThan(1);
    for (const line of planned.titleLines) {
      expect(measureText(line, 18, 700)).toBeLessThanOrEqual(width);
    }
    expect(planned.running.length).toBeGreaterThan(1);
    for (const line of planned.running) {
      const last = line.at(-1)!;
      expect(
        last.x + measureText(last.text, last.size, last.weight),
      ).toBeLessThanOrEqual(width);
    }
    expect(planned.runningH).toBeGreaterThan(20);
  });

  it("fits the first entry under a long title on page 1", () => {
    const document = logDocument({
      fields: 6,
      days: 3,
      rowsPerDay: 1,
      multiline: (field) => field >= 3,
      answer: (field) => (field >= 3 ? text(1600) : "ок"),
    });
    expect(overfull(plan(document, text(200)))).toEqual([]);
  });

  // An exhaustive layout sweep: CI runners need longer than Vitest's 5s default.
  it("never plans more onto a page than the page body holds", () => {
    const failures: string[] = [];
    for (const fields of [3, 6, 12, 25, 40]) {
      for (const labelLength of [undefined, 120, 200]) {
        for (const answer of [0, 300, 1600]) {
          for (const multiline of [false, true]) {
            for (const title of [30, 200]) {
              const document = logDocument({
                fields,
                days: 3,
                rowsPerDay: 2,
                failEvery: 4,
                ...(labelLength ? { labelLength } : {}),
                ...(answer > 0
                  ? {
                      answer: (field: number) =>
                        field % 3 === 2 ? text(answer) : "ок",
                      multiline: (field: number) =>
                        multiline && field % 3 === 2,
                    }
                  : {}),
              });
              const pages = overfull(plan(document, text(title)));
              if (pages.length > 0) {
                failures.push(
                  `${fields}f ${labelLength}l ${answer}a ${multiline} ${title}t: p${pages.join(",")}`,
                );
              }
            }
          }
        }
      }
    }
    for (const title of [30, 200]) {
      for (const document of [
        checklistDocument({
          questions: 4,
          dates: 6,
          areas: 3,
          itemsPerArea: 7,
        }),
        gridDocument({ times: 6, days: 40, blocks: 3 }),
      ]) {
        const pages = overfull(plan(document, text(title)));
        if (pages.length > 0)
          failures.push(`${document.id} ${title}t: p${pages.join(",")}`);
      }
    }
    expect(failures).toEqual([]);
  }, 30_000);

  it("prints a norm note taller than a page once, split across pages", () => {
    const document = logDocument({ fields: 3, days: 4, rowsPerDay: 2 });
    if (document.body.shape !== "log") throw new Error("not a log");
    const options = Array.from(
      { length: 29 },
      (_, index) => `${text(110)} ${index + 1}`,
    ).join(", ");
    document.body.log.groups[0].norms = [options, options, null];

    const planned = plan(document);
    const pieces = planned.pages.flatMap((page) =>
      page.flatMap((block) =>
        block.type === "fragment"
          ? block.items.flatMap((item) =>
              item.kind === "row" && item.fullWidth ? item.notes : [],
            )
          : [],
      ),
    );
    const lines = pieces.flatMap((note) => note.lines).join(" ");

    expect(pieces.length).toBeGreaterThan(1);
    expect(lines.split(options).length - 1).toBe(2);
    expect(overfull(planned)).toEqual([]);
  });
});
