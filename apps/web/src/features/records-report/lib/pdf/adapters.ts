import type { DeviationRow } from "../deviation-rows";
import type { EntryLog, EntryLogRow } from "../entry-log";
import type {
  ChecklistRow,
  DailyChecklist,
  GridCell,
  JournalDocument,
  ReadingsGrid,
} from "../journal-document";
import type { JournalPdfLabels } from "./labels";
import type {
  CellTone,
  PdfCell,
  PdfColumn,
  PdfNote,
  PdfRow,
  PdfTable,
} from "./table";

/** "Борислав Константинов" → "Б. Константинов": a signature column, not a roster. */
export function shortName(name: string): string {
  const [first, ...rest] = name.trim().split(/\s+/);
  if (!first) return name;
  return rest.length === 0 ? first : `${first[0]}. ${rest.join(" ")}`;
}

const unanswered = (row: EntryLogRow) =>
  row.status === "missed" || row.status === "open";

function byCell(row: EntryLogRow, labels: JournalPdfLabels): PdfCell {
  if (row.recordedBy === undefined) return null;
  return {
    text:
      row.recordedBy === null ? labels.unknownUser : shortName(row.recordedBy),
  };
}

function entryCell(row: EntryLogRow, index: number): PdfCell {
  const cell = row.cells[index];
  if (!cell) return null;
  if (row.status === "voided") return { text: cell.text, tone: "struck" };
  return cell.fails ? { text: cell.text, tone: "fail" } : { text: cell.text };
}

function actionNote(
  text: string | null,
  label: string,
  labels: JournalPdfLabels,
): PdfNote {
  return text === null
    ? { kind: "action", label, text: labels.noAction, tone: "fail" }
    : { kind: "action", label, text };
}

function rowNotes(row: EntryLogRow, labels: JournalPdfLabels): PdfNote[] {
  if (row.status === "voided") {
    return [
      {
        kind: "marker",
        label: null,
        text: labels.status.voided,
        tone: "muted",
      },
    ];
  }
  if (row.status !== "fail") return [];
  return [
    actionNote(row.correctiveAction, labels.columns.correctiveAction, labels),
  ];
}

const statusTag = (row: EntryLogRow, labels: JournalPdfLabels): PdfCell => ({
  text: labels.status[row.status],
  tone: row.status as CellTone,
});

function gridValue(cell: GridCell | null, labels: JournalPdfLabels): PdfCell {
  if (!cell) return null;
  // A time nobody recorded stays blank, the way a paper journal leaves it.
  if (cell.text === "") return null;
  const tone: CellTone | undefined = cell.voided
    ? "struck"
    : cell.fails
      ? "fail"
      : undefined;
  return {
    text: cell.text,
    ...(tone ? { tone } : {}),
    ...(cell.late ? { sub: labels.lateSuffix } : {}),
  };
}

function gridTable(
  document: JournalDocument,
  grid: ReadingsGrid,
  labels: JournalPdfLabels,
): PdfTable {
  return {
    title: document.name,
    normLabel: labels.norm,
    continuedLabel: labels.continued,
    columns: [
      { key: "date", header: labels.columns.date, kind: "lead", bold: true },
      ...grid.times.map((time, index): PdfColumn => ({
        key: `t${index}`,
        header: time,
        kind: "field",
        align: "right",
      })),
      {
        key: "by",
        header: labels.columns.by,
        kind: "lead",
        muted: true,
        grows: true,
      },
    ],
    sections: grid.blocks.map((block) => ({
      heading: {
        title: block.targetName ?? document.name,
        norm: block.norm === null ? null : `${labels.norm} ${block.norm}`,
      },
      items: block.rows.map((row): PdfRow => ({
        kind: "row",
        cells: [
          { text: row.date },
          ...row.cells.map((cell) => gridValue(cell, labels)),
          row.recordedBy.length === 0
            ? null
            : { text: [...new Set(row.recordedBy.map(shortName))].join(", ") },
        ],
        notes: [
          ...row.correctiveActions.map((action) =>
            actionNote(
              action.text,
              `${labels.columns.correctiveAction} (${action.time})`,
              labels,
            ),
          ),
          ...row.voidedTimes.map((time): PdfNote => ({
            kind: "marker",
            label: null,
            text: labels.voidedAt(time),
            tone: "muted",
          })),
        ],
      })),
    })),
  };
}

function resultCell(row: ChecklistRow, labels: JournalPdfLabels): PdfCell {
  const tone: CellTone = row.status === "fail" ? "failed" : row.status;
  return {
    text: labels.status[row.status],
    tone,
    ...(row.late ? { sub: labels.lateSuffix } : {}),
  };
}

function checklistTable(
  document: JournalDocument,
  checklist: DailyChecklist,
  labels: JournalPdfLabels,
): PdfTable {
  return {
    title: document.name,
    normLabel: labels.norm,
    continuedLabel: labels.continued,
    noteIndent: 16,
    columns: [
      { key: "item", header: labels.columns.item, kind: "lead", grows: true },
      ...checklist.columns.map((field): PdfColumn => ({
        key: field.fieldId,
        header: field.label,
        kind: "field",
        ...(field.numeric ? { align: "right" as const } : {}),
      })),
      { key: "result", header: labels.columns.result, kind: "lead" },
      { key: "by", header: labels.columns.by, kind: "lead", muted: true },
    ],
    sections: checklist.sheets.map((sheet) => ({
      heading: {
        title: `${sheet.date} · ${sheet.time}`,
        aside: labels.sheetSummary(sheet.summary),
      },
      items: sheet.groups.flatMap((group) => [
        ...(group.area === null
          ? []
          : [{ kind: "sub" as const, text: group.area }]),
        ...group.rows.map((row): PdfRow => ({
          kind: "row",
          ...(group.area === null ? {} : { indent: 10 }),
          cells: [
            { text: row.itemName },
            ...checklist.columns.map((_, index) =>
              unanswered(row)
                ? { text: "—", tone: "muted" as const }
                : entryCell(row, index),
            ),
            resultCell(row, labels),
            byCell(row, labels),
          ],
          notes: rowNotes(row, labels),
        })),
      ]),
    })),
  };
}

const EMPTY_ANSWER = /^[-–—]?$/;

function logTable(
  document: JournalDocument,
  log: EntryLog,
  labels: JournalPdfLabels,
): PdfTable {
  const indexed = log.columns.map((field, index) => ({ field, index }));
  // A free-text answer reads as a sentence under its row, not as a column of one-word lines.
  const shown = indexed.filter(({ field }) => !field.multiline);
  const spilled = indexed.filter(({ field }) => field.multiline);

  const fieldCells = (row: EntryLogRow): PdfCell[] => {
    if (!unanswered(row))
      return shown.map(({ index }) => entryCell(row, index));
    return shown.map((_, position) =>
      position === 0 ? statusTag(row, labels) : null,
    );
  };

  return {
    title: document.name,
    normLabel: labels.norm,
    continuedLabel: labels.continued,
    columns: [
      { key: "date", header: labels.columns.date, kind: "lead", bold: true },
      { key: "time", header: labels.columns.time, kind: "lead", muted: true },
      ...shown.map(({ field }): PdfColumn => ({
        key: field.fieldId,
        header: field.label,
        kind: "field",
        ...(field.numeric ? { align: "right" as const } : {}),
      })),
      { key: "by", header: labels.columns.by, kind: "lead", muted: true },
    ],
    sections: log.groups.map((group) => ({
      heading: group.targetName === null ? null : { title: group.targetName },
      norms: [
        null,
        null,
        ...shown.map(({ index }) => group.norms[index] ?? null),
        null,
      ],
      items: group.days.flatMap((day) =>
        day.rows.map((row, rowIndex): PdfRow => ({
          kind: "row",
          ...(rowIndex > 0 ? { repeat: true } : {}),
          cells: [
            { text: day.date },
            { text: row.time, ...(row.late ? { sub: labels.lateSuffix } : {}) },
            ...fieldCells(row),
            byCell(row, labels),
          ],
          notes: [
            ...(unanswered(row) && shown.length === 0
              ? [
                  {
                    kind: "marker" as const,
                    label: null,
                    text: labels.status[row.status],
                  },
                ]
              : []),
            ...spilled.flatMap(({ field, index }): PdfNote[] => {
              const text = row.cells[index]?.text.trim() ?? "";
              return EMPTY_ANSWER.test(text)
                ? []
                : [{ kind: "answer", label: field.label, text }];
            }),
            ...rowNotes(row, labels),
          ],
        })),
      ),
    })),
  };
}

export function journalTable(
  document: JournalDocument,
  labels: JournalPdfLabels,
): PdfTable {
  const { body } = document;
  if (body.shape === "grid") return gridTable(document, body.grid, labels);
  if (body.shape === "checklist")
    return checklistTable(document, body.checklist, labels);
  return logTable(document, body.log, labels);
}

function failedText(row: DeviationRow, labels: JournalPdfLabels): string {
  return row.failed
    .map((answer) =>
      answer.limit === null
        ? `${answer.label}: ${answer.text}`
        : `${answer.label}: ${answer.text} (${labels.limit(answer.limit)})`,
    )
    .join("; ");
}

export function deviationsTable(
  rows: DeviationRow[],
  labels: JournalPdfLabels,
): PdfTable {
  return {
    title: labels.deviationsTitle,
    normLabel: labels.norm,
    continuedLabel: labels.continued,
    columns: [
      { key: "date", header: labels.columns.date, kind: "lead", bold: true },
      { key: "time", header: labels.columns.time, kind: "lead", muted: true },
      { key: "check", header: labels.columns.check, kind: "lead" },
      { key: "failed", header: labels.columns.whatFailed, kind: "field" },
      { key: "by", header: labels.columns.by, kind: "lead", muted: true },
    ],
    sections: [
      {
        heading: null,
        items: rows.map((row): PdfRow => ({
          kind: "row",
          cells: [
            { text: row.date },
            { text: row.time },
            {
              text:
                row.targetName === null
                  ? row.title
                  : `${row.title} · ${row.targetName}`,
            },
            { text: failedText(row, labels), tone: "fail" },
            {
              text:
                row.recordedBy === null
                  ? labels.unknownUser
                  : shortName(row.recordedBy),
            },
          ],
          notes: [
            actionNote(
              row.correctiveAction,
              labels.columns.correctiveAction,
              labels,
            ),
          ],
        })),
      },
    ],
  };
}
