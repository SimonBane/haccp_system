/** What a cell is saying, beyond its text: drives its colour, chip or icon. */
export type CellTone =
  | "fail"
  | "struck"
  | "muted"
  | "missed"
  | "open"
  | "done"
  | "failed"
  | "voided";

/** `sub` is a small muted second line, such as the late suffix. */
export type PdfCell = {
  text: string;
  tone?: CellTone;
  bold?: boolean;
  sub?: string;
} | null;

export type PdfColumn = {
  key: string;
  header: string;
  /** Lead columns (date, time, item, result, by) frame the entry; field columns are the form's. */
  kind: "lead" | "field";
  align?: "right";
  bold?: boolean;
  muted?: boolean;
  /** Takes spare width even though it is not a field. */
  grows?: boolean;
};

export type PdfNote = {
  kind: "action" | "answer" | "marker";
  label: string | null;
  text: string;
  tone?: "fail" | "muted";
};

export type PdfRow = {
  kind: "row";
  cells: PdfCell[];
  notes: PdfNote[];
  /** Continues the previous row's day, so its date is not repeated. */
  repeat?: boolean;
  indent?: number;
};

/** An area's name above the items checked in it. */
export type PdfSub = { kind: "sub"; text: string };

export type PdfHeading = {
  title: string;
  norm?: string | null;
  aside?: string;
};

export type PdfSection = {
  heading: PdfHeading | null;
  /** Aligned with the columns. */
  norms?: (string | null)[];
  /** Norms too long for their column, printed once under the heading. */
  normNote?: string;
  items: (PdfRow | PdfSub)[];
};

/** Every journal shape and the deviations page, in one form the layout understands. */
export type PdfTable = {
  title: string;
  /** Labels the norm note under a heading. */
  normLabel: string;
  /** Follows a heading whose section carries on from the previous page. */
  continuedLabel: string;
  columns: PdfColumn[];
  sections: PdfSection[];
  noteIndent?: number;
};
