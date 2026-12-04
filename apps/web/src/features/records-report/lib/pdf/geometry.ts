import type { CellTone } from "./table";

export const A4 = { w: 595.28, h: 841.89 };

/** No top header, so the top margin matches the gap under the footer. */
export const PAGE_PAD = { top: 20, bottom: 42, x: 40 };

export type Orientation = "portrait" | "landscape";

export function pageBody(orientation: Orientation): { w: number; h: number } {
  const [w, h] = orientation === "landscape" ? [A4.h, A4.w] : [A4.w, A4.h];
  return { w: w - 2 * PAGE_PAD.x, h: h - PAGE_PAD.top - PAGE_PAD.bottom };
}

export type TypeSize = 8.5 | 7.5;

export type Metrics = {
  size: TypeSize;
  head: number;
  note: number;
  padX: number;
  padY: number;
  lineH: number;
  headLineH: number;
  noteLineH: number;
};

/** Line boxes stay at 1.4× the size: react-pdf silently drops text whose box is shorter. */
export const LINE_HEIGHT = 1.4;

export function metrics(size: TypeSize): Metrics {
  const head = size - 1;
  const note = size - 0.5;
  return {
    size,
    head,
    note,
    padX: size >= 8 ? 6 : 4.5,
    padY: 3.5,
    lineH: size * LINE_HEIGHT,
    headLineH: head * LINE_HEIGHT,
    noteLineH: note * LINE_HEIGHT,
  };
}

export const NOTE = { rule: 2, padX: 6, padY: 3, gap: 3, top: 2, bottom: 6 };

/** A table's outline, inside the page body on both sides. */
export const FRAME = 0.75;
export const HEADING_H = 24;
export const HEADING = { title: 11, norm: 9.5, small: 8, padX: 6 };
export const SECTION_GAP = 14;
export const SIGN_OFF_H = 46;

/** A token wider than this breaks inside itself rather than widening its column. */
export const TOKEN_CAP = 84;
export const IDEAL_CAP = 190;
export const MAX_HEAD_LINES = 3;
export const MAX_ROW_LINES = 3;
export const TALL_ROWS_ALLOWED = 0.1;
/** Past this many lines at the widest a column gets, an answer prints under its row. */
export const SPILL_LINES = 6;
export const NORM_SPILL_LINES = 3;

/** Room a tone's chip padding or icon takes beside its text. */
export const DECORATION: Record<CellTone, number> = {
  fail: 0,
  missed: 10,
  open: 10,
  done: 11,
  failed: 11,
  voided: 11,
  struck: 0,
  muted: 0,
};
