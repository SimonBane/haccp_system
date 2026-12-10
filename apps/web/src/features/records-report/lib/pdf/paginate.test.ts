import { describe, expect, it } from "vitest";
import type { JournalDocument } from "../journal-document";
import { journalTable } from "./adapters";
import { layoutCards } from "./cards";
import {
  layoutTable,
  type LaidCard,
  type LaidRow,
  type TableLayout,
} from "./fit";
import { checklistDocument, logDocument, TEST_LABELS } from "./fixtures";
import {
  FRAME,
  SECTION_GAP,
  SIGN_OFF_H,
  pageBody,
  type Orientation,
} from "./geometry";
import {
  paginate,
  showsLead,
  type PageBlock,
  type PaginateOptions,
} from "./paginate";

const OPTIONS: PaginateOptions = { titleH: 60, runningH: 20, signOff: true };

function table(
  document: JournalDocument,
  orientation: Orientation = "portrait",
): TableLayout {
  const layout = layoutTable(
    journalTable(document, TEST_LABELS),
    orientation,
    8.5,
  );
  if (!layout) throw new Error("layout did not fit");
  return layout;
}

const fragments = (page: PageBlock[]) =>
  page.filter(
    (block): block is Extract<PageBlock, { type: "fragment" }> =>
      block.type === "fragment",
  );

/** What the renderer draws: frames included, gaps only where the plan puts them. */
function height(page: PageBlock[], options: PaginateOptions): number {
  return page.reduce((sum, block) => {
    if (block.type === "title") return sum + options.titleH;
    if (block.type === "running") return sum + options.runningH;
    if (block.type === "signOff") return sum + SIGN_OFF_H;
    if (block.type === "gap") return sum + SECTION_GAP;
    return (
      sum +
      2 * FRAME +
      block.section.headingH +
      block.section.headerH +
      block.items.reduce((total, item) => total + item.h, 0)
    );
  }, 0);
}

const room = (orientation: Orientation) => pageBody(orientation).h - 2;

const rows = (pages: PageBlock[][]) =>
  pages.flatMap((page) =>
    fragments(page).flatMap((fragment) =>
      fragment.items.filter((item): item is LaidRow => item.kind === "row"),
    ),
  );

describe("paginate", () => {
  it("never puts more on a page than the page holds", () => {
    for (const [layout, orientation] of [
      [
        table(logDocument({ fields: 6, days: 30, rowsPerDay: 3 }), "landscape"),
        "landscape",
      ],
      [
        table(
          checklistDocument({
            questions: 4,
            dates: 10,
            areas: 2,
            itemsPerArea: 4,
          }),
          "landscape",
        ),
        "landscape",
      ],
    ] as const) {
      const pages = paginate(layout, OPTIONS);
      expect(pages.length).toBeGreaterThan(1);
      for (const page of pages) {
        expect(height(page, OPTIONS)).toBeLessThanOrEqual(room(orientation));
      }
    }
  });

  it("never splits a row", () => {
    const layout = table(
      logDocument({ fields: 4, days: 30, rowsPerDay: 3, failEvery: 4 }),
    );
    const placed = rows(paginate(layout, OPTIONS));
    const all = layout.sections.flatMap((section) => section.items);
    expect(placed).toHaveLength(all.length);
    expect(new Set(placed).size).toBe(all.length);
    expect(placed.every((row) => all.includes(row))).toBe(true);
  });

  it("starts pages with the title, then a continuation line", () => {
    const pages = paginate(
      table(logDocument({ fields: 4, days: 30, rowsPerDay: 3 })),
      OPTIONS,
    );
    expect(pages[0]![0]).toEqual({ type: "title" });
    for (const page of pages.slice(1))
      expect(page[0]).toEqual({ type: "running" });
  });

  it("keeps a section that fits a page on one page", () => {
    const layout = table(
      checklistDocument({ questions: 4, dates: 3, areas: 1, itemsPerArea: 13 }),
      "landscape",
    );
    const pages = paginate(layout, OPTIONS);
    expect(pages).toHaveLength(3);
    for (const page of pages) {
      expect(fragments(page)).toHaveLength(1);
      expect(fragments(page)[0]!.continued).toBe(false);
    }
  });

  it("packs short sections onto one page", () => {
    const layout = table(
      checklistDocument({ questions: 4, dates: 3, areas: 1, itemsPerArea: 2 }),
      "landscape",
    );
    const pages = paginate(layout, OPTIONS);
    expect(pages).toHaveLength(1);
    expect(fragments(pages[0]!)).toHaveLength(3);
  });

  it("keeps a day's rows together", () => {
    const pages = paginate(
      table(logDocument({ fields: 3, days: 30, rowsPerDay: 3 })),
      OPTIONS,
    );
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) {
      const [first] = fragments(page)[0]!.items;
      expect(first!.kind === "row" && first.repeat).toBe(false);
    }
  });

  it("keeps an area row with its first row", () => {
    const pages = paginate(
      table(
        checklistDocument({
          questions: 2,
          dates: 1,
          areas: 3,
          itemsPerArea: 15,
        }),
      ),
      OPTIONS,
    );
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) {
      for (const fragment of fragments(page))
        expect(fragment.items.at(-1)!.kind).not.toBe("sub");
    }
  });

  it("keeps the sign-off with the last rows", () => {
    const layout = table(logDocument({ fields: 3, days: 30, rowsPerDay: 3 }));
    const pages = paginate(layout, OPTIONS);
    const last = pages.at(-1)!;
    const lastRow = layout.sections.at(-1)!.items.at(-1)!;

    expect(last.at(-1)).toEqual({ type: "signOff" });
    expect(fragments(last).flatMap((fragment) => fragment.items)).toContain(
      lastRow,
    );
    expect(
      fragments(last).flatMap((fragment) => fragment.items).length,
    ).toBeGreaterThan(1);
  });

  it("repeats the header and marks continued fragments", () => {
    const layout = table(logDocument({ fields: 3, days: 30, rowsPerDay: 3 }));
    const pages = paginate(layout, OPTIONS);
    const [first, second] = [
      fragments(pages[0]!)[0]!,
      fragments(pages[1]!)[0]!,
    ];
    expect(first.continued).toBe(false);
    expect(second.continued).toBe(true);
    expect(second.section).toBe(first.section);
  });

  it("splits a note taller than a page at a line boundary", () => {
    const long = "Месото е прието с охладена температура и е проверено "
      .repeat(40)
      .slice(0, 2000)
      .trim();
    const layout = table(
      logDocument({ fields: 6, days: 1, rowsPerDay: 1, answer: () => long }),
      "landscape",
    );
    const [original] = layout.sections[0]!.items as LaidRow[];
    expect(original!.h).toBeGreaterThan(pageBody("landscape").h);

    const pages = paginate(layout, OPTIONS);
    const parts = rows(pages);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts[0]!.continuation).toBe(false);
    expect(parts[0]!.cells).toEqual(original!.cells);
    for (const part of parts.slice(1)) {
      expect(part.continuation).toBe(true);
      expect(part.cells.every((cell) => cell === null)).toBe(true);
    }
    expect(
      parts.flatMap((part) => part.notes.flatMap((note) => note.lines)),
    ).toEqual(original!.notes.flatMap((note) => note.lines));
    for (const page of pages) {
      expect(height(page, OPTIONS)).toBeLessThanOrEqual(
        pageBody("landscape").h,
      );
    }
  });

  it("splits a card taller than a page between its pair rows", () => {
    const layout = layoutCards(
      journalTable(
        logDocument({ fields: 50, days: 1, rowsPerDay: 1, labelLength: 200 }),
        TEST_LABELS,
      ),
    );
    const [original] = layout.sections[0]!.items as LaidCard[];
    expect(original!.h).toBeGreaterThan(pageBody("portrait").h);

    const pages = paginate(layout, OPTIONS);
    const parts = pages.flatMap((page) =>
      fragments(page).flatMap((fragment) => fragment.items as LaidCard[]),
    );
    expect(parts.length).toBeGreaterThan(1);
    expect(parts[0]!.lead).toEqual(original!.lead);
    expect(
      parts
        .slice(1)
        .every((part) => part.continuation && part.lead.length === 0),
    ).toBe(true);
    expect(parts.flatMap((part) => part.grid)).toEqual(original!.grid);
    for (const page of pages) {
      expect(height(page, OPTIONS)).toBeLessThanOrEqual(pageBody("portrait").h);
    }
  });

  it("reserves the wrapped continuation line", () => {
    const layout = table(logDocument({ fields: 3, days: 30, rowsPerDay: 3 }));
    const tall = { ...OPTIONS, runningH: 60 };
    const pages = paginate(layout, tall);
    for (const page of pages)
      expect(height(page, tall)).toBeLessThanOrEqual(room("portrait"));
    expect(pages.length).toBeGreaterThanOrEqual(
      paginate(layout, OPTIONS).length,
    );
  });

  it("omits the sign-off when asked", () => {
    const pages = paginate(
      table(logDocument({ fields: 3, days: 2, rowsPerDay: 1 })),
      {
        ...OPTIONS,
        signOff: false,
      },
    );
    expect(pages.flat().some((block) => block.type === "signOff")).toBe(false);
  });

  it("puts a gap between fragments and none before the sign-off or at a page's end", () => {
    const pages = paginate(
      table(
        checklistDocument({
          questions: 2,
          dates: 8,
          areas: 1,
          itemsPerArea: 3,
        }),
        "landscape",
      ),
      OPTIONS,
    );
    const types = pages.map((page) => page.map((block) => block.type));
    expect(types.flat()).toContain("gap");
    for (const page of types) {
      page.forEach((type, index) => {
        if (type === "gap") {
          expect(page[index - 1]).toBe("fragment");
          expect(page[index + 1]).toBe("fragment");
        }
        if (type === "fragment" && page[index + 1] === "fragment")
          throw new Error("missing gap");
      });
    }
  });

  it("throws instead of looping when a header leaves no room for rows", () => {
    const layout = table(logDocument({ fields: 3, days: 2, rowsPerDay: 1 }));
    const blocked = {
      ...layout,
      sections: layout.sections.map((section) => ({
        ...section,
        headerH: pageBody("portrait").h,
      })),
    };
    expect(() => paginate(blocked, OPTIONS)).toThrow();
  });
});

describe("showsLead", () => {
  const layout = table(logDocument({ fields: 3, days: 1, rowsPerDay: 2 }));
  const [first, second] = layout.sections[0]!.items as LaidRow[];

  it("shows a day's date once", () => {
    expect(showsLead([first!, second!], 0)).toBe(true);
    expect(showsLead([first!, second!], 1)).toBe(false);
  });

  it("shows the date on a continued page whose first entry is only a note's rest", () => {
    const rest: LaidRow = {
      ...first!,
      cells: first!.cells.map(() => null),
      repeat: true,
      cellsH: 0,
      continuation: true,
    };
    expect(showsLead([rest, second!], 1)).toBe(true);
  });
});
