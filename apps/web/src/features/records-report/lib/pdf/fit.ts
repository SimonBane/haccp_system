import type { PdfFontWeight } from "./fonts";
import {
  DECORATION,
  FRAME,
  HEADING,
  HEADING_H,
  IDEAL_CAP,
  LINE_HEIGHT,
  MAX_HEAD_LINES,
  MAX_ROW_LINES,
  NORM_SPILL_LINES,
  NOTE,
  SPILL_LINES,
  TALL_ROWS_ALLOWED,
  TOKEN_CAP,
  metrics,
  pageBody,
  type Metrics,
  type Orientation,
  type TypeSize,
} from "./geometry";
import { breakPieces, flowSegments, measureText, wrapText } from "./measure";
import type {
  CellTone,
  PdfCell,
  PdfColumn,
  PdfHeading,
  PdfNote,
  PdfRow,
  PdfSection,
  PdfTable,
} from "./table";

export type LaidCell = {
  text: string;
  tone?: CellTone;
  weight: PdfFontWeight;
  lines: string[];
  sub: string | null;
};

export type LaidNote = {
  kind: PdfNote["kind"];
  /** Printed before the first line; null when the label is too wide and takes lines of its own. */
  label: string | null;
  /** How many leading `lines` are the label, wrapped because it is wider than the note. */
  labelLines: number;
  tone?: "fail" | "muted";
  lines: string[];
  h: number;
};

export type LaidRow = {
  kind: "row";
  cells: (LaidCell | null)[];
  notes: LaidNote[];
  repeat: boolean;
  indent: number;
  cellsH: number;
  h: number;
  /** The rest of a note that did not fit the previous page: no cells. */
  continuation: boolean;
  /** The section's norm note: no cells, its note spans the frame. */
  fullWidth: boolean;
};

export type LaidSub = { kind: "sub"; text: string; lines: string[]; h: number };

export type CardPair = { label: string[]; value: LaidCell };

/** A piece of a card's lead line, placed at `x` so a long item name wraps inside the card. */
export type LeadSegment = {
  text: string;
  size: number;
  weight: PdfFontWeight;
  muted: boolean;
  x: number;
};

export type LaidCard = {
  kind: "card";
  lead: LeadSegment[][];
  grid: { pairs: CardPair[]; h: number }[];
  notes: LaidNote[];
  cellsH: number;
  h: number;
  continuation: boolean;
};

export type LaidItem = LaidRow | LaidSub | LaidCard;

export type HeadingSegment = {
  text: string;
  size: number;
  weight: PdfFontWeight;
  muted: boolean;
  role: "title" | "norm" | "continued" | "aside";
  x: number;
};

export type LaidSection = {
  heading: PdfHeading | null;
  /** Always holds the continued label's room, so a fragment's height never depends on its page. */
  headingLines: HeadingSegment[][];
  headingH: number;
  /** Column header and norms: everything repeated above a continued fragment. */
  headerH: number;
  normLines: string[][] | null;
  items: LaidItem[];
};

export type TableLayout = {
  mode: "table";
  orientation: Orientation;
  m: Metrics;
  widths: number[];
  headLines: string[][];
  noteIndent: number;
  columns: PdfColumn[];
  sections: LaidSection[];
  avgLines: number;
};

const SUB_SIZE_DROP = 1.5;
const ARROW = "↓";

export function cellWeight(
  cell: NonNullable<PdfCell>,
  column: PdfColumn,
): PdfFontWeight {
  if (cell.tone === "fail" || cell.bold || column.bold) return 700;
  return cell.tone === "done" ? 600 : 400;
}

/** A norm prints under its column title, so it names itself instead of borrowing the date column. */
export const labelledNorm = (label: string, norm: string) => `${label} ${norm}`;

const rowsOf = (table: PdfTable): PdfRow[] =>
  table.sections.flatMap((section) =>
    section.items.filter((item): item is PdfRow => item.kind === "row"),
  );

/** Content too long for any column leaves the grid, so no row outgrows a page. */
export function spillOversized(table: PdfTable, size: TypeSize): PdfTable {
  const m = metrics(size);
  const tooLong = (
    text: string,
    fontSize: number,
    weight: PdfFontWeight,
    limit: number,
  ) => wrapText(text, IDEAL_CAP, fontSize, weight).length > limit;

  const spillRow = (row: PdfRow): PdfRow => {
    const spilled: PdfNote[] = [];
    const cells = row.cells.map((cell, c): PdfCell => {
      const column = table.columns[c]!;
      if (!cell || column.kind !== "field") return cell;
      if (!tooLong(cell.text, size, cellWeight(cell, column), SPILL_LINES))
        return cell;
      spilled.push({ kind: "answer", label: column.header, text: cell.text });
      return { text: ARROW, tone: "muted" };
    });
    if (spilled.length === 0) return row;
    const firstOwn = row.notes.findIndex((note) => note.kind !== "answer");
    const at = firstOwn === -1 ? row.notes.length : firstOwn;
    return {
      ...row,
      cells,
      notes: [...row.notes.slice(0, at), ...spilled, ...row.notes.slice(at)],
    };
  };

  const spillSection = (section: PdfSection): PdfSection => {
    const moved: string[] = section.normNote ? [section.normNote] : [];
    const norms = section.norms?.map((norm, c) => {
      if (
        !norm ||
        !tooLong(
          labelledNorm(table.normLabel, norm),
          m.head,
          600,
          NORM_SPILL_LINES,
        )
      ) {
        return norm;
      }
      moved.push(`${table.columns[c]!.header}: ${norm}`);
      return null;
    });
    return {
      ...section,
      ...(norms ? { norms } : {}),
      ...(moved.length > 0 ? { normNote: moved.join("\n") } : {}),
      items: section.items.map((item) =>
        item.kind === "row" ? spillRow(item) : item,
      ),
    };
  };

  return { ...table, sections: table.sections.map(spillSection) };
}

function longestToken(
  text: string,
  size: number,
  weight: PdfFontWeight,
): number {
  let longest = 0;
  for (const word of text.split(/[ \t\n]+/)) {
    const whole = measureText(word, size, weight);
    if (whole <= TOKEN_CAP) {
      longest = Math.max(longest, whole);
      continue;
    }
    // Only a long token (a lot number, a double surname) may break inside itself.
    for (const piece of breakPieces(word)) {
      longest = Math.max(
        longest,
        Math.min(measureText(piece, size, weight), TOKEN_CAP),
      );
    }
  }
  return longest + 1;
}

function widest(text: string, size: number, weight: PdfFontWeight): number {
  return Math.max(
    ...text.split("\n").map((line) => measureText(line, size, weight)),
  );
}

/** Column widths from what the columns hold, or null when this width and size cannot hold them. */
export function fitColumns(
  table: PdfTable,
  avail: number,
  m: Metrics,
): number[] | null {
  const rows = rowsOf(table);

  const columns = table.columns.map((column, c) => {
    const headMin = longestToken(column.header, m.head, 600);
    const headFull = measureText(column.header, m.head, 600);
    const headIdeal = Math.max(
      headMin,
      Math.min(headFull, headFull * 0.56 + 4),
    );

    let cellMin = 0;
    let cellIdeal = 0;
    for (const row of rows) {
      const cell = row.cells[c];
      if (!cell || cell.text === "") continue;
      const weight = cellWeight(cell, column);
      const extra =
        (cell.tone ? DECORATION[cell.tone] : 0) +
        (c === 0 ? (row.indent ?? 0) : 0);
      const sub = cell.sub
        ? measureText(cell.sub, m.size - SUB_SIZE_DROP, 400)
        : 0;
      cellIdeal = Math.max(
        cellIdeal,
        widest(cell.text, m.size, weight) + extra,
        sub,
      );
      cellMin = Math.max(
        cellMin,
        longestToken(cell.text, m.size, weight) + extra,
        sub,
      );
    }
    for (const section of table.sections) {
      const raw = section.norms?.[c];
      if (!raw) continue;
      const norm = labelledNorm(table.normLabel, raw);
      cellIdeal = Math.max(cellIdeal, measureText(norm, m.head, 600));
      cellMin = Math.max(cellMin, longestToken(norm, m.head, 600));
    }

    const min = Math.max(headMin, cellMin) + 2 * m.padX;
    const ideal = Math.max(
      min,
      Math.min(Math.max(headIdeal, cellIdeal), IDEAL_CAP) + 2 * m.padX,
    );
    return {
      min,
      ideal,
      grows: column.kind === "field" || column.grows === true,
    };
  });

  const sumMin = columns.reduce((sum, column) => sum + column.min, 0);
  const sumIdeal = columns.reduce((sum, column) => sum + column.ideal, 0);
  if (sumMin > avail) return null;

  if (sumIdeal <= avail) {
    const growers = columns.filter((column) => column.grows);
    const takers = growers.length === 0 ? columns : growers;
    const pool = takers.reduce((sum, column) => sum + column.ideal, 0);
    return columns.map((column) =>
      takers.includes(column)
        ? column.ideal + ((avail - sumIdeal) * column.ideal) / pool
        : column.ideal,
    );
  }

  const stretch = sumIdeal - sumMin;
  return columns.map(
    (column) =>
      column.min + ((avail - sumMin) * (column.ideal - column.min)) / stretch,
  );
}

/** A heading wraps rather than clipping: forms name their items, and the name can be long. */
export function layoutHeading(
  heading: PdfHeading | null,
  continuedLabel: string,
  frameInner: number,
): { headingLines: HeadingSegment[][]; headingH: number } {
  if (!heading) return { headingLines: [], headingH: 0 };
  const width = frameInner - 2 * HEADING.padX;
  const aside = heading.aside
    ? {
        text: heading.aside,
        size: HEADING.small,
        weight: 400 as const,
        muted: true,
        role: "aside" as const,
      }
    : null;
  const asideW = aside
    ? measureText(aside.text, aside.size, aside.weight) + 12
    : 0;
  const segments: Omit<HeadingSegment, "x">[] = [
    {
      text: heading.title,
      size: HEADING.title,
      weight: 700,
      muted: false,
      role: "title",
    },
    ...(heading.norm
      ? [
          {
            text: `· ${heading.norm}`,
            size: HEADING.norm,
            weight: 600 as const,
            muted: false,
            role: "norm" as const,
          },
        ]
      : []),
    {
      text: continuedLabel,
      size: HEADING.small,
      weight: 400,
      muted: true,
      role: "continued",
    },
  ];
  const lines = flowSegments(
    segments,
    width - asideW,
    measureText("  ", HEADING.norm, 400),
  );
  if (aside)
    lines[0]!.push({
      ...aside,
      x: width - measureText(aside.text, aside.size, aside.weight),
    });
  return {
    headingLines: lines,
    headingH: HEADING_H + (lines.length - 1) * HEADING.title * LINE_HEIGHT,
  };
}

export function layoutNote(note: PdfNote, width: number, m: Metrics): LaidNote {
  const room = width - NOTE.rule - 2 * NOTE.padX;
  const weight = note.tone === "fail" ? 600 : 400;
  const indent = note.label ? measureText(`${note.label}: `, m.note, 600) : 0;
  const base = { kind: note.kind, ...(note.tone ? { tone: note.tone } : {}) };
  if (note.label && indent > room) {
    const label = wrapText(`${note.label}:`, room, m.note, 600);
    const lines = [...label, ...wrapText(note.text, room, m.note, weight)];
    return {
      ...base,
      label: null,
      labelLines: label.length,
      lines,
      h: noteHeight(lines.length, m),
    };
  }
  const lines = wrapText(note.text, room, m.note, weight, indent);
  return {
    ...base,
    label: note.label,
    labelLines: 0,
    lines,
    h: noteHeight(lines.length, m),
  };
}

/** An area's name, wrapped in bold across the frame. */
export function layoutSub(text: string, width: number, m: Metrics): LaidSub {
  const lines = wrapText(text, width, m.size, 700);
  return { kind: "sub", text, lines, h: lines.length * m.lineH + 7 };
}

/** The section's over-long norms, printed once as its first entry so they can split like a note. */
export function normEntry(
  text: string | undefined,
  label: string,
  width: number,
  m: Metrics,
): LaidRow[] {
  if (!text) return [];
  const notes = [layoutNote({ kind: "marker", label, text }, width, m)];
  return [
    {
      kind: "row",
      cells: [],
      notes,
      repeat: false,
      indent: 0,
      cellsH: 0,
      h: notesHeight(notes),
      continuation: false,
      fullWidth: true,
    },
  ];
}

export function noteHeight(lineCount: number, m: Metrics): number {
  return lineCount * m.noteLineH + 2 * NOTE.padY + 1;
}

export function notesHeight(notes: LaidNote[]): number {
  if (notes.length === 0) return 0;
  return (
    notes.reduce((sum, note) => sum + note.h, 0) +
    (notes.length - 1) * NOTE.gap +
    NOTE.top +
    NOTE.bottom
  );
}

export function layoutTable(
  source: PdfTable,
  orientation: Orientation,
  size: TypeSize,
): TableLayout | null {
  const table = spillOversized(source, size);
  const m = metrics(size);
  const body = pageBody(orientation);
  const width = body.w - 2 * FRAME;
  const widths = fitColumns(table, width, m);
  if (!widths) return null;

  const inner = (c: number) => widths[c]! - 2 * m.padX;
  const headLines = table.columns.map((column, c) =>
    wrapText(column.header, inner(c), m.head, 600),
  );
  const maxHead = Math.max(...headLines.map((lines) => lines.length));
  if (maxHead > MAX_HEAD_LINES) return null;
  const columnHeadH = maxHead * m.headLineH + 9;

  const noteIndent = table.noteIndent ?? widths[0]!;
  const noteWidth = width - noteIndent - 2 * m.padX;

  let count = 0;
  let tall = 0;
  let totalLines = 0;

  const sections = table.sections.map((section): LaidSection => {
    const normLines = section.norms?.some(Boolean)
      ? section.norms.map((norm, c) =>
          norm
            ? wrapText(
                labelledNorm(table.normLabel, norm),
                inner(c),
                m.head,
                600,
              )
            : [],
        )
      : null;
    const normH = normLines
      ? Math.max(...normLines.map((lines) => lines.length)) * m.headLineH + 5
      : 0;

    const items = section.items.map((item): LaidItem => {
      if (item.kind === "sub")
        return layoutSub(item.text, width - 2 * m.padX, m);

      const indent = item.indent ?? 0;
      const cells = item.cells.map((cell, c): LaidCell | null => {
        if (!cell || cell.text === "") return null;
        const weight = cellWeight(cell, table.columns[c]!);
        const room =
          inner(c) -
          (cell.tone ? DECORATION[cell.tone] : 0) -
          (c === 0 ? indent : 0);
        return {
          text: cell.text,
          ...(cell.tone ? { tone: cell.tone } : {}),
          weight,
          lines: wrapText(cell.text, room, m.size, weight),
          sub: cell.sub ?? null,
        };
      });
      const lines = Math.max(
        1,
        ...cells.map((cell) =>
          cell ? cell.lines.length + (cell.sub ? 1 : 0) : 0,
        ),
      );
      count += 1;
      totalLines += lines;
      if (lines > MAX_ROW_LINES) tall += 1;

      const notes = item.notes.map((note) => layoutNote(note, noteWidth, m));
      const cellsH = lines * m.lineH + 2 * m.padY + 1;
      return {
        kind: "row",
        cells,
        notes,
        repeat: item.repeat ?? false,
        indent,
        cellsH,
        h: cellsH + notesHeight(notes),
        continuation: false,
        fullWidth: false,
      };
    });

    return {
      heading: section.heading,
      ...layoutHeading(section.heading, table.continuedLabel, width),
      headerH: columnHeadH + normH,
      normLines,
      items: [
        ...normEntry(section.normNote, table.normLabel, width - 2 * m.padX, m),
        ...items,
      ],
    };
  });

  if (count > 0 && tall / count > TALL_ROWS_ALLOWED) return null;

  return {
    mode: "table",
    orientation,
    m,
    widths,
    headLines,
    noteIndent,
    columns: table.columns,
    sections,
    avgLines: count === 0 ? 1 : totalLines / count,
  };
}
