import type { FormVersionSummary, RecordItem } from "@haccp/shared";
import { describe, expect, it } from "vitest";
import { buildAnswerFormatters } from "@/features/forms/lib/answer-format";
import { toJournalDocuments } from "../../lib/journal-document";
import type { DeviationRow } from "../../lib/deviation-rows";
import type { JournalDocument } from "../../lib/journal-document";
import {
  checklistDocument,
  gridDocument,
  logDocument,
  TEST_LABELS,
} from "../../lib/pdf/fixtures";
import {
  planJournalPdf,
  renderJournalPdf,
  type JournalPdfProps,
} from "./journal-pdf";

const VERSION = "00000000-0000-4000-8000-000000000001";
const FORM: FormVersionSummary = {
  id: VERSION,
  formId: "00000000-0000-4000-8000-000000000002",
  formName: "Хладилни камери",
  category: "temperature",
  appliesTo: "per_item",
  onDemand: false,
  version: 2,
  publishedAt: "2026-10-01T08:00:00.000Z",
  definition: {
    correctiveAction: "required_on_fail",
    fields: [
      {
        id: "temperature",
        type: "measurement",
        label: "Температура",
        required: true,
        parameter: "temperature",
        unit: "celsius",
        limits: { min: null, max: 7 },
      },
    ],
  },
};

function reading(entryDate: string, value: number): RecordItem {
  const id = `00000000-0000-4000-8000-0000000${entryDate.replaceAll("-", "").slice(3)}`;
  return {
    id,
    kind: "scheduled",
    occurrenceId: id,
    taskTemplateId: null,
    entryDate,
    entryTime: "08:00",
    availableAt: null,
    dueAt: null,
    title: FORM.formName,
    formVersionId: VERSION,
    category: "temperature",
    targetId: "00000000-0000-4000-8000-000000000003",
    targetName: "Камера 1",
    targetKind: "equipment",
    area: null,
    resolvedLimits: { temperature: { min: null, max: 7 } },
    roomKey: null,
    displayState: "submitted",
    recordState: "submitted",
    timing: "on_time",
    result: value > 7 ? "fail" : "pass",
    record: {
      recordId: id,
      createdAt: `${entryDate}T06:00:00.000Z`,
      createdBy: null,
      recordedAt: `${entryDate}T06:00:00.000Z`,
      recordedBy: { id, firstName: "Борис", lastName: "Оператор" },
      voidedAt: null,
      voidedBy: null,
      values: {
        temperature: {
          type: "measurement",
          value,
          unit: "celsius",
          min: null,
          max: 7,
          fails: value > 7,
        },
      },
      corrective:
        value > 7 ? { answers: [], note: "Стоката е преместена" } : null,
    },
  } as RecordItem;
}

const CLEANING_VERSION = "00000000-0000-4000-8000-000000000011";
const CLEANING: FormVersionSummary = {
  ...FORM,
  id: CLEANING_VERSION,
  formId: "00000000-0000-4000-8000-000000000012",
  formName: "Почистване",
  category: "cleaning",
  definition: {
    correctiveAction: "optional",
    fields: [
      {
        id: "disinfected",
        type: "choice",
        label: "Дезинфекцирано",
        required: true,
        multiple: false,
        options: [
          { id: "yes", label: "Да", fails: false },
          { id: "no", label: "Не", fails: true },
        ],
      },
    ],
  },
};

function cleaned(
  suffix: string,
  targetName: string,
  area: RecordItem["area"] = null,
): RecordItem {
  const id = `00000000-0000-4000-8000-0000000002${suffix}`;
  return {
    ...reading("2026-11-01", 3),
    id,
    occurrenceId: id,
    title: CLEANING.formName,
    formVersionId: CLEANING_VERSION,
    category: "cleaning",
    targetId: id,
    targetName,
    targetKind: area ? "component" : "equipment",
    area,
    resolvedLimits: {},
    result: "pass",
    record: {
      ...reading("2026-11-01", 3).record!,
      recordId: id,
      values: {
        disinfected: { type: "choice", value: ["yes"], fails: false },
      },
      corrective: null,
    },
  } as RecordItem;
}

const CONTEXT = "Месарница · 01.11.2026 - 30.11.2026";

function props(
  documents: JournalDocument[],
  deviations: DeviationRow[] | null = null,
): JournalPdfProps {
  return { labels: TEST_LABELS, context: CONTEXT, documents, deviations };
}

async function render(input: JournalPdfProps) {
  const raw = (await renderJournalPdf(input)).toString("latin1");
  const boxes = [...raw.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map(
    (match) => ({
      w: Number(match[1]),
      h: Number(match[2]),
    }),
  );
  return { raw, pages: raw.match(/\/Type \/Page\b/g)?.length ?? 0, boxes };
}

const DEVIATION: DeviationRow = {
  id: "d1",
  date: "02.11.2026",
  time: "13:00",
  title: "Температура на хладилни съоръжения",
  targetName: "Витрина 2",
  failed: [{ label: "Температура", text: "6,8 °C", limit: "≤ 4 °C" }],
  correctiveAction: "Стоката е преместена в камера 1.",
  recordedBy: "Мария Георгиева",
};

describe("renderJournalPdf", () => {
  it.each([
    ["one-field grid", () => gridDocument({ times: 3, days: 12, blocks: 1 })],
    [
      "checklist with areas",
      () =>
        checklistDocument({
          questions: 4,
          dates: 3,
          areas: 2,
          itemsPerArea: 5,
        }),
    ],
    [
      "six-field log",
      () => logDocument({ fields: 6, days: 10, rowsPerDay: 2, failEvery: 5 }),
    ],
    [
      "twelve-field log",
      () => logDocument({ fields: 12, days: 5, rowsPerDay: 2, offset: 6 }),
    ],
    [
      "twenty-field log",
      () => logDocument({ fields: 20, days: 3, rowsPerDay: 2, failEvery: 3 }),
    ],
  ])(
    "renders the %s with the planned pages and orientation",
    async (_, make) => {
      const input = props([make()]);
      const [planned] = planJournalPdf(input);
      const { pages, boxes } = await render(input);

      expect(pages).toBe(planned!.pages.length);
      expect(boxes).toHaveLength(pages);
      for (const box of boxes) {
        expect(box.w > box.h).toBe(planned!.layout.orientation === "landscape");
      }
    },
    60_000,
  );

  it("renders journals built from records, one plan per journal", async () => {
    const context = {
      formVersions: { [VERSION]: FORM, [CLEANING_VERSION]: CLEANING },
      format: buildAnswerFormatters({
        locale: "bg",
        symbol: () => "°C",
        yes: "Да",
        no: "Не",
      }),
      limits: () => "≤ 7 °C",
    };
    const input = props(
      toJournalDocuments(
        [
          reading("2026-11-01", 3),
          reading("2026-11-02", 9),
          cleaned("01", "Под", {
            id: "00000000-0000-4000-8000-000000000300",
            name: "Цех",
          }),
          cleaned("02", "Мивка"),
        ],
        context,
      ),
      [],
    );
    const planned = planJournalPdf(input);
    const { raw, pages } = await render(input);

    expect(raw.startsWith("%PDF-")).toBe(true);
    expect(planned).toHaveLength(2);
    // The empty deviations report prints one page of its own.
    expect(pages).toBe(
      planned.reduce((sum, each) => sum + each.pages.length, 0) + 1,
    );
  }, 60_000);

  it("embeds the Latin, Cyrillic and math fonts for a norm and a spilled answer", async () => {
    const long = "Партидата е приета след допълнителна проверка "
      .repeat(30)
      .trim();
    const { raw } = await render(
      props([
        logDocument({
          fields: 4,
          days: 1,
          rowsPerDay: 1,
          answer: (f) => (f === 1 ? long : "ок"),
        }),
      ]),
    );
    const fonts = new Set(
      [...raw.matchAll(/\/BaseFont \/[A-Z]{6}\+([\w-]+)/g)].map((m) => m[0]),
    );
    expect([...fonts].some((name) => name.includes("NotoSansMath"))).toBe(true);
    expect(
      [...fonts].filter((name) => name.includes("NotoSans-")).length,
    ).toBeGreaterThanOrEqual(2);
  }, 60_000);

  it("embeds each font once, however many Cyrillic runs the pages hold", async () => {
    const { raw } = await render(
      props([logDocument({ fields: 6, days: 4, rowsPerDay: 5, failEvery: 3 })]),
    );
    // A Type0 font names its subset twice: in its own dictionary and its descendant's.
    const subsets = new Set(
      [...raw.matchAll(/\/BaseFont \/([A-Z]{6}\+[\w-]+)/g)].map(
        (match) => match[1],
      ),
    );
    expect(subsets.size).toBeLessThanOrEqual(7);
  }, 60_000);

  it("prints oversized answers without adding unplanned pages", async () => {
    const long = "Месото е прието с охладена температура и е проверено "
      .repeat(40)
      .slice(0, 2000);
    const choices = Array.from(
      { length: 30 },
      (_, index) =>
        `Отговаря на изискванията за опаковане и етикетиране, вариант ${index + 1}`,
    ).join(", ");
    const input = props([
      logDocument({
        fields: 6,
        days: 2,
        rowsPerDay: 1,
        answer: (f) => (f === 0 ? long : f === 5 ? choices : "ок"),
      }),
    ]);
    const [planned] = planJournalPdf(input);
    expect((await render(input)).pages).toBe(planned!.pages.length);
  }, 60_000);

  it("prints a page saying so when the period has no records", async () => {
    expect((await render(props([]))).pages).toBe(1);
  }, 30_000);

  it("prints the deviations after the journals", async () => {
    const input = props(
      [gridDocument({ times: 3, days: 2, blocks: 1 })],
      [DEVIATION, DEVIATION, DEVIATION],
    );
    const planned = planJournalPdf(input);
    expect(planned).toHaveLength(2);
    expect((await render(input)).pages).toBe(
      planned.reduce((sum, each) => sum + each.pages.length, 0),
    );
  }, 60_000);
});
