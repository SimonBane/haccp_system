import {
  LINE_HEIGHT,
  NOTE,
  DECORATION,
  metrics,
  pageBody,
  type Metrics,
} from "./geometry";
import {
  cellWeight,
  layoutNote,
  notesHeight,
  spillOversized,
  type CardPair,
  type LaidCard,
  type LaidItem,
  type LaidSection,
  type LeadSegment,
} from "./fit";
import { measureText, wrapText } from "./measure";
import type { PdfRow, PdfTable } from "./table";

export type CardLayout = {
  mode: "cards";
  orientation: "portrait";
  m: Metrics;
  pad: number;
  gap: number;
  pairW: number;
  labelSize: number;
  labelLineH: number;
  leadLineH: number;
  sections: LaidSection[];
};

const PAD = 9;
const GAP = 14;
const PER_ROW = 3;
const LABEL_SIZE = 7;
const LEAD_GAP = 10;

/** Lays lead cells left to right, wrapping a long one onto further lines inside the card. */
function leadLines(
  segments: { text: string; size: number; weight: LeadSegment["weight"]; muted: boolean }[],
  width: number,
): LeadSegment[][] {
  const lines: LeadSegment[][] = [[]];
  let x = 0;
  for (const segment of segments) {
    let wrapped = wrapText(segment.text.replace(/\n/g, " · "), width, segment.size, segment.weight, x);
    if (x > 0 && wrapped[0] === "") {
      wrapped = wrapped.slice(1);
      lines.push([]);
      x = 0;
    }
    wrapped.forEach((text, index) => {
      if (index > 0) {
        lines.push([]);
        x = 0;
      }
      lines.at(-1)!.push({ ...segment, text, x });
      x += measureText(text, segment.size, segment.weight);
    });
    x += LEAD_GAP;
  }
  return lines;
}

/** One block per entry: holds any form, because a field takes a label–value pair, not a column. */
export function layoutCards(source: PdfTable): CardLayout {
  const m = metrics(8.5);
  const table = spillOversized(source, m.size);
  const body = pageBody("portrait");
  const inner = body.w - 2 * PAD;
  const pairW = (inner - GAP * (PER_ROW - 1)) / PER_ROW;
  const labelLineH = LABEL_SIZE * LINE_HEIGHT;
  const leadLineH = (m.size + 1) * LINE_HEIGHT;

  const card = (row: PdfRow, norms: (string | null)[] | undefined): LaidCard => {
    const lead: Parameters<typeof leadLines>[0] = [];
    const pairs: CardPair[] = [];

    table.columns.forEach((column, c) => {
      const cell = row.cells[c] ?? null;
      if (column.kind !== "field") {
        if (!cell || cell.text === "") return;
        const text = cell.sub ? `${cell.text} · ${cell.sub}` : cell.text;
        const first = lead.length === 0;
        lead.push({
          text,
          size: first ? m.size + 1 : m.size,
          weight: first || column.bold || cell.bold ? 700 : 400,
          muted: !first && column.muted === true,
        });
        return;
      }
      const norm = norms?.[c];
      const value = cell && cell.text !== "" ? cell : { text: "—", tone: "muted" as const };
      const weight = cellWeight(value, column);
      const decoration = value.tone ? DECORATION[value.tone] : 0;
      pairs.push({
        label: wrapText(norm ? `${column.header} · ${norm}` : column.header, pairW, LABEL_SIZE, 600),
        value: {
          text: value.text,
          ...(value.tone ? { tone: value.tone } : {}),
          weight,
          lines: wrapText(value.text, pairW - decoration, m.size, weight),
          sub: "sub" in value ? (value.sub ?? null) : null,
        },
      });
    });

    const grid: LaidCard["grid"] = [];
    for (let index = 0; index < pairs.length; index += PER_ROW) {
      const chunk = pairs.slice(index, index + PER_ROW);
      grid.push({
        pairs: chunk,
        h:
          Math.max(
            ...chunk.map(
              (pair) =>
                pair.label.length * labelLineH +
                (pair.value.lines.length + (pair.value.sub ? 1 : 0)) * m.lineH,
            ),
          ) + 6,
      });
    }

    const leadLaid = leadLines(lead, inner);
    const notes = row.notes.map((note) => layoutNote(note, inner, m));
    const cellsH = 7 + leadLaid.length * leadLineH + 4 + grid.reduce((sum, each) => sum + each.h, 0) + 4;
    return {
      kind: "card",
      lead: leadLaid,
      grid,
      notes,
      cellsH,
      h: cellsH + notesHeight(notes),
      continuation: false,
    };
  };

  const sections = table.sections.map((section): LaidSection => {
    const normNote = section.normNote
      ? layoutNote({ kind: "marker", label: table.normLabel, text: section.normNote }, inner, m)
      : null;
    return {
      heading: section.heading,
      headingH: section.heading ? 24 : 0,
      headerH: normNote ? normNote.h + NOTE.top + NOTE.bottom : 0,
      normLines: null,
      normNote,
      items: section.items.map(
        (item): LaidItem =>
          item.kind === "sub"
            ? { kind: "sub", text: item.text, h: m.lineH + 7 }
            : card(item, section.norms),
      ),
    };
  });

  return {
    mode: "cards",
    orientation: "portrait",
    m,
    pad: PAD,
    gap: GAP,
    pairW,
    labelSize: LABEL_SIZE,
    labelLineH,
    leadLineH,
    sections,
  };
}
