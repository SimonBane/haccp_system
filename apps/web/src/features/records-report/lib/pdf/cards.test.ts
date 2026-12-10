import { describe, expect, it } from "vitest";
import { journalTable } from "./adapters";
import { layoutCards } from "./cards";
import type { LaidCard } from "./fit";
import { checklistDocument, logDocument, TEST_LABELS } from "./fixtures";
import { pageBody } from "./geometry";
import { measureText } from "./measure";

const cardsOf = (layout: ReturnType<typeof layoutCards>) =>
  layout.sections.flatMap((section) =>
    section.items.filter((item): item is LaidCard => item.kind === "card"),
  );

describe("layoutCards", () => {
  it("lays out three pairs per row", () => {
    const layout = layoutCards(
      journalTable(
        logDocument({ fields: 7, days: 1, rowsPerDay: 1 }),
        TEST_LABELS,
      ),
    );
    expect(layout.orientation).toBe("portrait");
    expect(layout.pairW).toBeCloseTo(
      (pageBody("portrait").w - 1.5 - 2 * 9 - 2 * 14) / 3,
      5,
    );
    expect(cardsOf(layout)[0]!.grid.map((row) => row.pairs.length)).toEqual([
      3, 3, 1,
    ]);
  });

  it("keeps every label and value inside its pair", () => {
    const layout = layoutCards(
      journalTable(
        logDocument({ fields: 50, days: 1, rowsPerDay: 2, labelLength: 200 }),
        TEST_LABELS,
      ),
    );
    for (const card of cardsOf(layout)) {
      for (const pair of card.grid.flatMap((row) => row.pairs)) {
        for (const line of pair.label) {
          expect(measureText(line, 7, 600)).toBeLessThanOrEqual(layout.pairW);
        }
        for (const line of pair.value.lines) {
          expect(measureText(line, 8.5, pair.value.weight)).toBeLessThanOrEqual(
            layout.pairW,
          );
        }
      }
    }
  });

  it("appends the norm to the label", () => {
    const layout = layoutCards(
      journalTable(
        logDocument({ fields: 4, days: 1, rowsPerDay: 1 }),
        TEST_LABELS,
      ),
    );
    const pair = cardsOf(layout)[0]!.grid[1]!.pairs[0]!;
    expect(pair.label.join(" ")).toBe("Температура при приемане · ≤ 4 °C");
  });

  it("prints a dash for an empty answer", () => {
    const layout = layoutCards(
      journalTable(
        logDocument({
          fields: 2,
          days: 1,
          rowsPerDay: 1,
          answer: (field) => (field === 1 ? "" : "ок"),
        }),
        TEST_LABELS,
      ),
    );
    expect(cardsOf(layout)[0]!.grid[0]!.pairs[1]!.value).toMatchObject({
      lines: ["—"],
      tone: "muted",
    });
  });

  it("leads with the date, time and recorder", () => {
    const layout = layoutCards(
      journalTable(
        logDocument({ fields: 2, days: 1, rowsPerDay: 1 }),
        TEST_LABELS,
      ),
    );
    const [line] = cardsOf(layout)[0]!.lead;
    expect(line!.map((segment) => segment.text)).toEqual([
      "01.11.2026",
      "07:00",
      "И. Иванов",
    ]);
    expect(line![0]).toMatchObject({ weight: 700, size: 9.5 });
  });

  it("wraps a long lead inside the card", () => {
    const document = checklistDocument({
      questions: 2,
      dates: 1,
      areas: 0,
      itemsPerArea: 1,
    });
    if (document.body.shape !== "checklist") throw new Error("not a checklist");
    document.body.checklist.sheets[0]!.groups[0]!.rows[0]!.itemName =
      "Хладилна витрина за охладено месо и колбаси с ".repeat(4).trim();
    const layout = layoutCards(journalTable(document, TEST_LABELS));
    const card = cardsOf(layout)[0]!;
    const inner = pageBody("portrait").w - 1.5 - 2 * 9;

    expect(card.lead.length).toBeGreaterThan(1);
    for (const line of card.lead) {
      const last = line.at(-1)!;
      expect(
        last.x + measureText(last.text, last.size, last.weight),
      ).toBeLessThanOrEqual(inner);
    }
  });

  it("keeps area rows between cards", () => {
    const layout = layoutCards(
      journalTable(
        checklistDocument({
          questions: 2,
          dates: 1,
          areas: 1,
          itemsPerArea: 2,
        }),
        TEST_LABELS,
      ),
    );
    expect(layout.sections[0]!.items.map((item) => item.kind)).toEqual([
      "sub",
      "card",
      "card",
    ]);
    expect(layout.sections[0]!.headerH).toBe(0);
  });
});
