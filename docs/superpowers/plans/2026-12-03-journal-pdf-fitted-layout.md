# Journal PDF Fitted Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the journal PDF so its columns, orientation, type size and page breaks follow the content of any form a customer can build, with no text clipped, overlapped or dropped.

**Architecture:** Pure functions in `apps/web/src/features/records-report/lib/pdf/` turn a `JournalDocument` into a generic table, measure text with the PDF's own fonts (fontkit), break lines, fit columns, pick a rung of the fit ladder and paginate. `components/pdf/journal-pdf.tsx` only draws the resulting boxes at fixed sizes with `@react-pdf/renderer`.

**Tech Stack:** TypeScript strict, `@react-pdf/renderer` 4.9.0, `fontkit` 3.0.0, fontsource Noto Sans woff files, Vitest 4, next-intl.

**Spec:** `docs/superpowers/specs/2026-12-03-journal-pdf-fitted-layout-design.md` — read it first; this plan does not restate its rationale.

## Global Constraints

- Work on a branch `feat/journal-pdf-fitted-layout` cut from `feat/inspection-journals` (this stacks on the unmerged journals work). Never commit to `main`.
- Commits: Conventional Commits, ≤72 chars, imperative, no trailing period. **No `Co-Authored-By` trailer and no Claude attribution** in any commit or PR.
- Body type 8.5pt, dense step 7.5pt (the floor), headers 1pt smaller semibold, line box `size × 1.4`, Text `lineHeight: 1.36`.
- Page padding `{ top: 20, bottom: 42, x: 40 }` on A4 (595.28 × 841.89pt) in both orientations.
- `TOKEN_CAP = 84`, `IDEAL_CAP = 190`, `MAX_HEAD_LINES = 3`, `MAX_ROW_LINES = 3`, tall-row allowance 10%, `SPILL_LINES = 6`, `NORM_SPILL_LINES = 3`.
- Fonts are measured and drawn from the same files, weights 400, 600 and 700; fallback order latin → cyrillic → math. Hyphenation stays disabled.
- Every new printed word goes through `JournalPdfLabels` and into both `apps/web/messages/en.json` and `bg.json` (key parity).
- Colours exactly as the spec's Visual style table. No zebra rows.
- Comments only for a non-obvious why, one line each (CLAUDE.md).
- Never run repo-wide `pnpm format`; format only touched files if at all.
- Tests import modules via `@/` or relative paths; no unit test opens a network connection. Reading font files from `node_modules` is allowed (the existing PDF test already does).

## Review Focus

1. A 2000-character single-line text answer or a 30-option multi-select answer in a log: it must print in full as a note under its row, and a note taller than a page must continue on the next page. Tests: Task 3 Step 1 (`spills an oversized cell into a note`), Task 5 Step 1 (`splits a note taller than a page at a line boundary`).
2. An 80-character answer with no spaces, hyphens or slashes (a pasted lot code): every wrapped line stays within its column. Test: Task 1 Step 1 (`breaks an unbroken token per character`).
3. A form at the builder's limits, 50 fields with 200-character labels: the ladder ends at cards and no pair label or value is wider than its pair. Test: Task 6 Step 1 (`falls back to cards at the builder's limits`).
4. A 200-character journal name: the title and the continuation line on pages 2+ wrap instead of overflowing, and pagination accounts for their real height. Test: Task 5 Step 1 (`reserves the wrapped continuation line`).
5. A character no embedded font has (an emoji in a text answer): measuring falls back to the first font and returns a finite width, wrapping does not throw. Test: Task 1 Step 1 (`measures a glyph no font has`).

---

## File Structure

| Path | Responsibility |
|---|---|
| `apps/web/src/features/records-report/lib/pdf/fonts.ts` | Font file paths and weights, shared by measuring and drawing |
| `lib/pdf/measure.ts` | `measureText`, `breakPieces`, `wrapText` |
| `lib/pdf/labels.ts` | `JournalPdfLabels` type (moved from `journal-pdf.tsx`) |
| `lib/pdf/table.ts` | Generic table types (`PdfTable` …) |
| `lib/pdf/adapters.ts` | Grid / checklist / log / deviations → `PdfTable`; `shortName` |
| `lib/pdf/geometry.ts` | Page box, metrics, layout constants |
| `lib/pdf/fit.ts` | Oversized-content spill, column fitting, `layoutTable` |
| `lib/pdf/cards.ts` | `layoutCards` |
| `lib/pdf/paginate.ts` | `paginate`, note splitting |
| `lib/pdf/journal-layout.ts` | Fit ladder: `planJournal` |
| `lib/pdf/fixtures.ts` | Deterministic `JournalDocument` / `PdfTable` builders for tests and the benchmark |
| `components/pdf/pdf-theme.ts` | `PDF_COLORS` |
| `components/pdf/pdf-fragments.tsx` | `Lines`, `Notes`, `SectionHeading`, `TableFragment`, `CardFragment`, `StatusIcon` |
| `components/pdf/journal-pdf.tsx` | Document, pages, title, continuation line, footer, sign-off, empty and deviations pages |
| `lib/entry-log.ts` | `EntryLogColumn` gains `multiline` |
| `apps/web/next.config.ts` | Trace weight 600 |
| `apps/web/package.json` | `fontkit` 3.0.0, `@types/fontkit` 2.0.9 (dev) |

`lib/pdf/…` paths below are relative to `apps/web/src/features/records-report/`. Every lib file gets a colocated `*.test.ts`.

---

### Task 1: Fonts and text measurement

**Files:**
- Create: `lib/pdf/fonts.ts`, `lib/pdf/measure.ts`, `lib/pdf/measure.test.ts`
- Modify: `apps/web/package.json`, `apps/web/next.config.ts:15-21`, `components/pdf/journal-pdf.tsx:71-97` (use `fonts.ts`)

**Interfaces:**
- Produces:
  - `PDF_FONT_WEIGHTS = [400, 600, 700] as const`; `type PdfFontWeight = 400 | 600 | 700`
  - `pdfFontFile(script: "latin" | "cyrillic" | "math", weight: PdfFontWeight): string` (math always resolves to the 400 file)
  - `PDF_FONT_FAMILY = ["NotoSans", "NotoSansCyrillic", "NotoSansMath"]`
  - `measureText(text: string, size: number, weight: PdfFontWeight): number` — points
  - `breakPieces(word: string): string[]` — splits after `-` or `/`
  - `wrapText(text: string, maxWidth: number, size: number, weight: PdfFontWeight, firstIndent?: number): string[]` — never returns `[]`; returns `[""]` for empty text

- [ ] **Step 1: Branch, commit the spec, add the dependency**

```bash
git checkout feat/inspection-journals
git checkout -b feat/journal-pdf-fitted-layout
git add docs/superpowers/specs/2026-12-03-journal-pdf-fitted-layout-design.md docs/superpowers/plans/2026-12-03-journal-pdf-fitted-layout.md
git commit -m "docs(records): design and plan the fitted journal PDF layout"
pnpm --filter @haccp/web add fontkit@3.0.0
pnpm --filter @haccp/web add -D @types/fontkit@2.0.9
```

`fontkit@3.0.0` is the version `@react-pdf/font@4.1.3` resolves; measurement and rendering must shape identically.

- [ ] **Step 2: Write the failing tests in `lib/pdf/measure.test.ts`**

```ts
describe("measureText", () => {
  it("is wider in bold than regular", () => {
    expect(measureText("Температура", 8.5, 700)).toBeGreaterThan(measureText("Температура", 8.5, 400));
  });
  it("scales with size", () => {
    expect(measureText("Камера", 17, 400)).toBeCloseTo(2 * measureText("Камера", 8.5, 400), 5);
  });
  it("measures mixed Latin, Cyrillic and math", () => {
    expect(measureText("≤ 4 °C Камера A", 8.5, 400)).toBeGreaterThan(30);
  });
  it("measures a glyph no font has", () => {
    const width = measureText("Добре 😀", 8.5, 400);
    expect(Number.isFinite(width)).toBe(true);
    expect(() => wrapText("😀".repeat(40), 40, 8.5, 400)).not.toThrow();
  });
});

describe("breakPieces", () => {
  it("breaks after hyphens and slashes", () => {
    expect(breakPieces("LOT-2026/11-A")).toEqual(["LOT-", "2026/", "11-", "A"]);
  });
});

describe("wrapText", () => {
  const fits = (lines: string[], max: number, weight: PdfFontWeight = 400) =>
    lines.every((line) => measureText(line, 8.5, weight) <= max);

  it("keeps text that fits on one line", () => {
    expect(wrapText("Охладено месо", 200, 8.5, 400)).toEqual(["Охладено месо"]);
  });
  it("breaks on spaces first", () => {
    const lines = wrapText("Почистване и дезинфекция на работни повърхности", 80, 8.5, 400);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((line) => !line.startsWith(" ") && !line.endsWith(" "))).toBe(true);
    expect(fits(lines, 80)).toBe(true);
  });
  it("breaks a long lot number after its hyphens", () => {
    const lines = wrapText("BG-2026-1104-778812-KR", 50, 8.5, 400);
    expect(lines.join("")).toBe("BG-2026-1104-778812-KR");
    expect(lines[0]!.endsWith("-")).toBe(true);
    expect(fits(lines, 50)).toBe(true);
  });
  it("breaks an unbroken token per character", () => {
    const token = "A1B2C3D4E5".repeat(8);
    const lines = wrapText(token, 40, 8.5, 400);
    expect(lines.join("")).toBe(token);
    expect(fits(lines, 40)).toBe(true);
  });
  it("keeps explicit newlines", () => {
    expect(wrapText("първи\nвтори", 200, 8.5, 400)).toEqual(["първи", "втори"]);
  });
  it("narrows only the first line by the indent", () => {
    const text = "дума ".repeat(30).trim();
    const lines = wrapText(text, 100, 8.5, 400, 60);
    expect(measureText(lines[0]!, 8.5, 400)).toBeLessThanOrEqual(40);
    expect(measureText(lines[1]!, 8.5, 400)).toBeGreaterThan(40);
  });
  it("returns one empty line for empty text", () => {
    expect(wrapText("", 100, 8.5, 400)).toEqual([""]);
  });
});
```

- [ ] **Step 3: Run to see them fail**

Run: `pnpm --filter @haccp/web exec vitest run src/features/records-report/lib/pdf/measure.test.ts`
Expected: FAIL, module `./measure` not found.

- [ ] **Step 4: Implement `fonts.ts` and `measure.ts`**

`fonts.ts` builds paths as `path.join(process.cwd(), "node_modules/@fontsource", pkg, "files", file)` exactly like today's `fontFile`. `measure.ts` opens each file once with `fontkit.openSync` (lazily, on first call), shapes per run of characters that resolve to the same font (a space joins the current run), sums `layout(run).advanceWidth / unitsPerEm × size`, and caches by `weight|text` in a `Map`. A character no font has measures with the latin font. `wrapText` follows the spike's algorithm: split paragraphs on `\n`, words on `/[ \t]+/`; a word that does not fit goes to a new line; a word that still does not fit is split with `breakPieces`; a piece that still does not fit is split per character. A line fits when `measureText(line) + indent <= maxWidth - 0.5`; the indent applies to the first line only.

- [ ] **Step 5: Point the current renderer at `fonts.ts` and trace weight 600**

Replace `FONTS`, `fontFile`, `notoWeights` and the inline family list in `journal-pdf.tsx` with `pdfFontFile` / `PDF_FONT_WEIGHTS` / `PDF_FONT_FAMILY`. In `next.config.ts` change the glob to `noto-sans-{latin,cyrillic}-{400,600,700}-normal.woff`.

- [ ] **Step 6: Run the tests and the existing PDF test**

Run: `pnpm --filter @haccp/web exec vitest run src/features/records-report`
Expected: PASS, including the unchanged `journal-pdf.test.ts`.

- [ ] **Step 7: Commit**

```bash
git add apps/web/package.json pnpm-lock.yaml apps/web/next.config.ts apps/web/src/features/records-report
git commit -m "feat(records): measure PDF text with the embedded fonts"
```

---

### Task 2: Generic table and adapters

**Files:**
- Create: `lib/pdf/labels.ts`, `lib/pdf/table.ts`, `lib/pdf/adapters.ts`, `lib/pdf/adapters.test.ts`, `lib/pdf/fixtures.ts`
- Modify: `lib/entry-log.ts:27-32,84-103` (add `multiline`), `components/pdf/journal-pdf.tsx` (import and re-export `JournalPdfLabels` from `lib/pdf/labels.ts`)

**Interfaces:**
- Consumes: `JournalDocument`, `GridCell`, `ChecklistRow`, `EntryLogRow`, `DeviationRow` (unchanged).
- Produces (`table.ts`):

```ts
export type CellTone = "fail" | "struck" | "muted" | "missed" | "open" | "done" | "failed" | "voided";
export type PdfCell = { text: string; tone?: CellTone; bold?: boolean; sub?: string } | null; // sub: small muted second line (late suffix)
export type PdfColumn = { key: string; header: string; kind: "lead" | "field"; align?: "right"; bold?: boolean; muted?: boolean; grows?: boolean };
export type PdfNote = { kind: "action" | "answer" | "marker"; label: string | null; text: string; tone?: "fail" | "muted" };
export type PdfRow = { kind: "row"; cells: PdfCell[]; notes: PdfNote[]; repeat?: boolean; indent?: number };
export type PdfSub = { kind: "sub"; text: string };
export type PdfHeading = { title: string; norm?: string | null; aside?: string };
export type PdfSection = { heading: PdfHeading | null; norms?: (string | null)[]; items: (PdfRow | PdfSub)[] };
export type PdfTable = { title: string; columns: PdfColumn[]; sections: PdfSection[]; noteIndent?: number };
```

- Produces (`adapters.ts`): `shortName(name: string): string`; `journalTable(document: JournalDocument, labels: JournalPdfLabels): PdfTable`; `deviationsTable(rows: DeviationRow[], labels: JournalPdfLabels): PdfTable`.
- Produces (`entry-log.ts`): `EntryLogColumn.multiline: boolean` — `true` for a `FIELD_TYPE.TEXT` field with `multiline: true` in the newest version that has the field.
- Produces (`fixtures.ts`): `logDocument(options: { fields: number; days: number; rowsPerDay: number; labelLength?: number; answer?: (field: number, row: number) => string; failEvery?: number }): JournalDocument`, `gridDocument(options: { times: number; days: number; blocks: number }): JournalDocument`, `checklistDocument(options: { questions: number; dates: number; areas: number; itemsPerArea: number }): JournalDocument`, `TEST_LABELS: JournalPdfLabels` (Bulgarian, moved out of `journal-pdf.test.ts`). Deterministic: no `Math.random`, no `Date.now`.

Mapping, per the spec's adapter table:

| Shape | Columns (in order) | Section heading | Notes per row |
|---|---|---|---|
| grid | date (lead, bold) · one per time (field, right) · by (lead, muted, grows) | `targetName ?? document.name`, `norm` = `` `${labels.norm} ${block.norm}` `` or null | one `action` per `correctiveActions` (label `` `${correctiveAction} (${time})` ``, null text → `noAction` with tone fail); one `marker` per voided time (`voidedAt(time)`, muted) |
| checklist | item (lead, grows) · one per question (field) · result (lead) · by (lead, muted) | `` `${date} · ${time}` ``, aside `sheetSummary(summary)`; `sub` item per non-null area; rows indented 10 under an area; `noteIndent: 16` | action / voided marker as for log |
| log | date (lead, bold) · time (lead, muted) · one per non-multiline field (field, right when numeric) · by (lead, muted) | `targetName` or null; `norms` aligned with columns (null for lead columns) | one `answer` per multiline field whose text is not empty or dash-only (label = field label); action / voided marker |
| deviations | date (lead, bold) · time (lead, muted) · task (lead) · what failed (field) · by (lead, muted) | none | one `action` (or `noAction`, tone fail) |

Rules: a log row with status missed/open puts a `{ text: status, tone: "missed" | "open" }` tag in the first field column and nulls the rest; a checklist row with missed/open shows `—` (muted) in every question and the status in result; a voided row strikes its cells (`tone: "struck"`) and adds a `marker` note `labels.status.voided` (muted); a failing cell has `tone: "fail"`; a late row puts `labels.lateSuffix` in `sub` of the time (log), result (checklist) or the reading cell (grid); recorder names go through `shortName` (grid: distinct names joined with `, `); `recordedBy === null` → `labels.unknownUser`; a log row whose day already started has `repeat: true`.

- [ ] **Step 1: Write the failing tests in `lib/pdf/adapters.test.ts`**

```ts
it("shortens a recorder to initial and surname with non-breaking spaces", () => {
  expect(shortName("Борислав Константинов")).toBe("Б. Константинов");
  expect(shortName("Мария")).toBe("Мария");
  expect(shortName("Анна Мария Петрова")).toBe("А. Мария Петрова");
});
it("maps a log to date, time, fields and by, without an action column", () => {
  const table = journalTable(logDocument({ fields: 3, days: 1, rowsPerDay: 2 }), TEST_LABELS);
  expect(table.columns.map((c) => c.kind)).toEqual(["lead", "lead", "field", "field", "field", "lead"]);
  expect(table.columns.some((c) => c.header === TEST_LABELS.columns.correctiveAction)).toBe(false);
  const rows = table.sections[0]!.items.filter((i) => i.kind === "row");
  expect(rows.map((r) => r.repeat ?? false)).toEqual([false, true]);
});
it("prints a corrective action and a missing one as notes", () => { /* failEvery: 1 → each failed row has one action note; a row with correctiveAction null → text TEST_LABELS.noAction, tone "fail" */ });
it("moves a multiline text field out of the columns into a note", () => { /* a field with multiline: true is absent from columns; its answer is an "answer" note labelled with the field label; "-" and "" give no note */ });
it("tags missed and open log rows in the first field", () => { /* cells[2] = { text: status.missed, tone: "missed" }, cells[3..] null */ });
it("strikes a voided row and marks it", () => { /* every field cell tone "struck"; notes include { kind: "marker", text: status.voided, tone: "muted" } */ });
it("adds the late suffix under the time", () => { /* time cell sub === lateSuffix */ });
it("maps a grid to one column per time and lists each recorder once", () => { /* gridDocument({ times: 3, ... }) → 5 columns; by cell text "И. Иванов, П. Петров" with no duplicates; heading.norm starts with TEST_LABELS.norm */ });
it("maps a checklist with area rows, indents and a summary aside", () => { /* sub items precede their rows; rows under an area have indent 10; heading.aside === sheetSummary(summary); noteIndent 16 */ });
it("maps deviations with the action as a note", () => { /* columns date,time,task,whatFailed,by; whatFailed text joins "label: value (limit …)" with "; " like failedText today */ });
```

Write each commented test fully with `expect` calls on the values named in its comment.

- [ ] **Step 2: Run to see them fail**

Run: `pnpm --filter @haccp/web exec vitest run src/features/records-report/lib/pdf/adapters.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Add `multiline` to `EntryLogColumn`, move `JournalPdfLabels` to `labels.ts` (re-export it from `journal-pdf.tsx`), implement `table.ts`, `adapters.ts`, `fixtures.ts`**

Fix `journal-document.test.ts` / `journal-layouts.test.ts` expectations that compare whole column objects by adding `multiline: false` — no other change to those files.

- [ ] **Step 4: Run the records-report tests**

Run: `pnpm --filter @haccp/web exec vitest run src/features/records-report`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/records-report
git commit -m "feat(records): map journals to a generic PDF table"
```

---

### Task 3: Column fitting and table layout

**Files:**
- Create: `lib/pdf/geometry.ts`, `lib/pdf/fit.ts`, `lib/pdf/fit.test.ts`

**Interfaces:**
- Consumes: `measureText`, `wrapText`, `breakPieces` (Task 1); `PdfTable` and friends (Task 2).
- Produces (`geometry.ts`):

```ts
export const A4 = { w: 595.28, h: 841.89 };
export const PAGE_PAD = { top: 20, bottom: 42, x: 40 };
export type Orientation = "portrait" | "landscape";
export function pageBody(orientation: Orientation): { w: number; h: number }; // page minus padding
export type TypeSize = 8.5 | 7.5;
export type Metrics = { size: TypeSize; head: number; note: number; padX: number; padY: number; lineH: number; headLineH: number; noteLineH: number };
export function metrics(size: TypeSize): Metrics; // head = size-1, note = size-0.5, padX = size >= 8 ? 6 : 4.5, padY = 3.5, lineH = size*1.4
export const NOTE = { rule: 2, padX: 6, padY: 3, gap: 3, top: 2, bottom: 6 };
export const HEADING_H = 24, SECTION_GAP = 14, SIGN_OFF_H = 46;
export const TOKEN_CAP = 84, IDEAL_CAP = 190, MAX_HEAD_LINES = 3, MAX_ROW_LINES = 3, TALL_ROWS_ALLOWED = 0.1, SPILL_LINES = 6, NORM_SPILL_LINES = 3;
export const DECORATION: Record<CellTone, number>; // fail 6, missed 10, open 10, done 11, failed 11, voided 11, others 0
```

- Produces (`fit.ts`):

```ts
export type LaidCell = { text: string; tone?: CellTone; weight: PdfFontWeight; lines: string[]; sub: string | null };
export type LaidNote = { kind: PdfNote["kind"]; label: string | null; tone?: "fail" | "muted"; lines: string[]; h: number };
export type LaidRow = { kind: "row"; cells: (LaidCell | null)[]; notes: LaidNote[]; repeat: boolean; indent: number; cellsH: number; h: number; continuation: boolean };
export type LaidSub = { kind: "sub"; text: string; h: number };
export type LaidSection = { heading: PdfHeading | null; headingH: number; headerH: number; normLines: string[][] | null; normNote: LaidNote | null; items: (LaidRow | LaidSub | LaidCard)[] };
export type TableLayout = { mode: "table"; orientation: Orientation; m: Metrics; widths: number[]; headLines: string[][]; noteIndent: number; columns: PdfColumn[]; sections: LaidSection[]; avgLines: number };
export function spillOversized(table: PdfTable, size: TypeSize): PdfTable;
export function fitColumns(table: PdfTable, avail: number, m: Metrics): number[] | null;
export function layoutTable(table: PdfTable, orientation: Orientation, size: TypeSize): TableLayout | null;
export function notesHeight(notes: LaidNote[]): number; // 0 for none, else sum(h) + gaps + NOTE.top + NOTE.bottom
```

Also declare in `fit.ts` (types only, so `cards.ts` → `fit.ts` has no cycle):

```ts
export type CardPair = { label: string[]; value: LaidCell };
export type LaidCard = { kind: "card"; lead: { text: string; bold: boolean; muted: boolean }[]; grid: { pairs: CardPair[]; h: number }[]; notes: LaidNote[]; cellsH: number; h: number; continuation: boolean };
```

Behaviour, copied from the spec and spike (`layout.ts` in the spec's section "Fitting columns"):
- `spillOversized`: a field cell whose `wrapText(text, IDEAL_CAP, size, weight)` has more than `SPILL_LINES` lines becomes `{ text: "↓", tone: "muted" }`, and its text is appended to the row's notes as `{ kind: "answer", label: column.header, text }` before any action note. A section norm whose wrap at `IDEAL_CAP` (head size, 600) exceeds `NORM_SPILL_LINES` becomes null in `norms` and is collected into the section's `normNote` text `` `${header}: ${norm}` `` (several joined with `\n`), labelled with `PdfTable.normLabel` — a new `normLabel: string` field on `PdfTable` that the adapters set from `labels.norm`.
- `fitColumns`: per column `min` = widest of `longestToken` over header (head size, 600), cells (cell weight, plus `DECORATION[tone]`, plus indent for column 0) and norms (head, 600), + `2 × padX`; a token wider than `TOKEN_CAP` counts its widest `breakPieces` piece, capped at `TOKEN_CAP`; `+1` per token. `ideal` = max(min, min(max(headerIdeal, widest cell line, norm width), IDEAL_CAP) + 2 × padX) where `headerIdeal = max(headerMin, min(full, full × 0.56 + 4))`. Return null if Σmin > avail; if Σideal ≤ avail give the spare to `field` and `grows` columns in proportion to their ideal (all columns if none); else `min + (avail − Σmin) × (ideal − min) / (Σideal − Σmin)`.
- `layoutTable`: null when `fitColumns` is null, when any header wraps to more than `MAX_HEAD_LINES` lines, or when more than `TALL_ROWS_ALLOWED` of rows need more than `MAX_ROW_LINES` lines. Row `cellsH = lines × lineH + 2 × padY + 1`, where a cell's line count includes its `sub` line; `h = cellsH + notesHeight(notes)`. Sub row `h = lineH + 7`. Header `headerH = maxHeadLines × headLineH + 9`, plus `maxNormLines × headLineH + 5` when the section has norms. `headingH = HEADING_H` when the section has a heading. Notes wrap to `bodyWidth − noteIndent − 2 × padX − NOTE.rule − 2 × NOTE.padX`, the label measured at note size 600 as a first-line indent; note `h = lines × noteLineH + 2 × NOTE.padY + 1`. `noteIndent` defaults to `widths[0]`. `normNote` adds its own height to `headerH`. `avgLines` = mean cell lines per row.

- [ ] **Step 1: Write the failing tests in `lib/pdf/fit.test.ts`**

```ts
it("gives short columns their content width and the rest to fields", () => {
  const table = journalTable(logDocument({ fields: 2, days: 3, rowsPerDay: 1 }), TEST_LABELS);
  const widths = fitColumns(table, pageBody("portrait").w, metrics(8.5))!;
  expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(pageBody("portrait").w, 3);
  expect(widths[2]).toBeGreaterThan(widths[1]!); // a field beats the time column
});
it("returns null when the minimums cannot fit", () => {
  const table = journalTable(logDocument({ fields: 50, days: 1, rowsPerDay: 1, labelLength: 200 }), TEST_LABELS);
  expect(fitColumns(table, pageBody("landscape").w, metrics(7.5))).toBeNull();
});
it("never wraps a cell line wider than its column", () => {
  const layout = layoutTable(journalTable(logDocument({ fields: 6, days: 5, rowsPerDay: 3 }), TEST_LABELS), "landscape", 8.5)!;
  for (const item of layout.sections.flatMap((s) => s.items)) {
    if (item.kind !== "row") continue;
    item.cells.forEach((cell, c) => cell?.lines.forEach((line) =>
      expect(measureText(line, 8.5, cell.weight)).toBeLessThanOrEqual(layout.widths[c]! - 2 * layout.m.padX)));
  }
});
it("rejects a layout whose headers need more than three lines", () => { /* labelLength 200, 6 fields, portrait 8.5 → null */ });
it("rejects a layout where over 10% of rows exceed three lines", () => { /* answers of ~120 chars in 6 fields, portrait → null; same table landscape → not null */ });
it("spills an oversized cell into a note", () => {
  const long = "Месото е прието с охладена температура ".repeat(52).slice(0, 2000);
  const doc = logDocument({ fields: 3, days: 1, rowsPerDay: 1, answer: (f) => (f === 1 ? long : "ок") });
  const layout = layoutTable(journalTable(doc, TEST_LABELS), "portrait", 8.5)!;
  const row = layout.sections[0]!.items.find((i) => i.kind === "row") as LaidRow;
  expect(row.cells[3]!.text).toBe("↓");
  expect(row.notes[0]!.label).toBe(doc.body.shape === "log" ? doc.body.log.columns[1]!.label : "");
  expect(row.notes[0]!.lines.join(" ").replace(/\s+/g, " ")).toBe(long.replace(/\s+/g, " ").trim());
});
it("moves an over-long norm to a note under the heading", () => { /* a column norm of 30 joined 40-char option labels → section.norms entry null, normNote text contains it */ });
it("indents notes to the first data column", () => { /* layout.noteIndent === layout.widths[0] for a log; 16 for a checklist */ });
```

- [ ] **Step 2: Run to see them fail**

Run: `pnpm --filter @haccp/web exec vitest run src/features/records-report/lib/pdf/fit.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `geometry.ts` and `fit.ts`; add `normLabel` to `PdfTable` and set it in the adapters**

- [ ] **Step 4: Run the tests**

Run: `pnpm --filter @haccp/web exec vitest run src/features/records-report/lib/pdf`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/records-report/lib/pdf
git commit -m "feat(records): fit PDF columns to what they hold"
```

---

### Task 4: Card layout

**Files:**
- Create: `lib/pdf/cards.ts`, `lib/pdf/cards.test.ts`

**Interfaces:**
- Consumes: Task 1, 2, 3 exports, including `CardPair` and `LaidCard` from `fit.ts`.
- Produces:

```ts
export type CardLayout = { mode: "cards"; orientation: "portrait"; m: Metrics; pad: 9; gap: 14; pairW: number; labelSize: 7; labelLineH: number; sections: LaidSection[] };
export function layoutCards(table: PdfTable): CardLayout; // always succeeds
```

Geometry per the spec's card paragraph: 8.5pt values, labels 7pt semibold muted (`labelLineH = 7 × 1.4`), `pairW = (pageBody("portrait").w − 2 × 9 − 2 × 14) / 3`, lead line = non-field cells (date one point larger and bold, others muted; `sub` joined with ` · `), each grid row `h = max over pairs(label lines × labelLineH + value lines × lineH) + 6`, card `cellsH = 7 + lineH + 4 + Σ grid h + 4`, `h = cellsH + notesHeight(notes)`. A label is `` `${header} · ${norm}` `` when the section has a norm for that column (after `spillOversized`, which runs first). An empty value prints `—` muted. Sub rows keep `h = lineH + 7`. `headerH = 0`.

- [ ] **Step 1: Write the failing tests in `lib/pdf/cards.test.ts`**

```ts
it("lays out three pairs per row", () => {
  const layout = layoutCards(journalTable(logDocument({ fields: 7, days: 1, rowsPerDay: 1 }), TEST_LABELS));
  const card = layout.sections[0]!.items[0] as LaidCard;
  expect(card.grid.map((r) => r.pairs.length)).toEqual([3, 3, 1]);
});
it("keeps every label and value inside its pair", () => { /* fields 50, labelLength 200: every label line at 7/600 and value line at 8.5/weight ≤ pairW */ });
it("appends the norm to the label", () => { /* label[0] starts with `${header} · ` */ });
it("prints a dash for an empty answer", () => { /* value.lines toEqual(["—"]), tone "muted" */ });
```

- [ ] **Step 2: Run to see them fail** — `pnpm --filter @haccp/web exec vitest run src/features/records-report/lib/pdf/cards.test.ts`, expected FAIL.
- [ ] **Step 3: Implement `layoutCards`.**
- [ ] **Step 4: Run** `pnpm --filter @haccp/web exec vitest run src/features/records-report/lib/pdf` — expected PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(records): lay out wide journals as one card per entry"`

---

### Task 5: Pagination

**Files:**
- Create: `lib/pdf/paginate.ts`, `lib/pdf/paginate.test.ts`

**Interfaces:**
- Consumes: `TableLayout | CardLayout`, `LaidRow`, `LaidCard`, `LaidSub`, `LaidSection`, constants (Tasks 3–4).
- Produces:

```ts
export type JournalLayout = TableLayout | CardLayout;
export type PageBlock =
  | { type: "title" }
  | { type: "running" }
  | { type: "fragment"; section: LaidSection; items: LaidSection["items"]; continued: boolean }
  | { type: "signOff" };
export type PaginateOptions = { titleH: number; runningH: number; signOff: boolean };
export function paginate(layout: JournalLayout, options: PaginateOptions): PageBlock[][];
export function splitNotes(item: LaidRow | LaidCard, room: number, m: Metrics): [LaidRow | LaidCard, LaidRow | LaidCard];
```

Algorithm: the spike's `paginate` (spec, "Pagination" rules 1–5) with three changes — the continuation line height is `options.runningH` (not a constant), the sign-off is reserved only when `options.signOff`, and rule 6:

```
before placing an item, if item.h > pageH − runningH − headRoom (it can never fit a page):
  room = what is left on this page (start a new page first if room < item.cellsH + one note line)
  [head, tail] = splitNotes(item, room)   // head: the cells + whole note lines that fit;
                                          // tail: continuation: true, cells all null, cellsH 0,
                                          // the remaining note lines (a split note keeps its label only on the head part)
  place head; new page with the section header repeated; repeat with tail
```

Page height checked against is `pageBody(orientation).h − 2`. Every page after the first starts with `{ type: "running" }`; the first page starts with `{ type: "title" }`.

- [ ] **Step 1: Write the failing tests in `lib/pdf/paginate.test.ts`**

Helper: `heights(page)` sums `titleH`/`runningH`/each fragment's `headingH + headerH + Σ item.h` + `SECTION_GAP` per fragment + `SIGN_OFF_H`.

```ts
it("never puts more on a page than the page holds", () => { /* for logDocument 6×30×3 landscape and checklist 4q×10 dates: every page's heights(page) ≤ pageBody(o).h */ });
it("never splits a row", () => { /* every LaidRow from the layout appears exactly once across all fragments (identity) */ });
it("keeps a section that fits a page on one page", () => { /* checklistDocument with 3 dates each ~60% of a page → 3 pages, each with exactly one fragment, none continued */ });
it("packs short sections onto one page", () => { /* 3 dates of 3 items each → 1 page */ });
it("keeps a day's rows together", () => { /* rows with repeat:true never start a fragment unless the day exceeds a page */ });
it("keeps an area row with its first row", () => { /* no fragment ends with a LaidSub */ });
it("keeps the sign-off with the last rows", () => { /* last page contains the last row and ends with signOff; no page is only a signOff */ });
it("repeats the header and marks continued fragments", () => { /* a section split across 2 pages: second fragment continued === true, same section object */ });
it("splits a note taller than a page at a line boundary", () => {
  /* one row whose action note is 3000 chars of words: the row appears as a head (cells present) and ≥1 tail (continuation, cells all null);
     joined note lines across parts equal the original note lines; every page fits */
});
it("reserves the wrapped continuation line", () => { /* runningH 40 vs 20 on the same layout → pages with 40 never overflow and count ≥ pages with 20 */ });
it("omits the sign-off when asked", () => { /* signOff:false → no signOff block */ });
```

- [ ] **Step 2: Run to see them fail** — `pnpm --filter @haccp/web exec vitest run src/features/records-report/lib/pdf/paginate.test.ts`, expected FAIL.
- [ ] **Step 3: Implement `paginate` and `splitNotes`.**
- [ ] **Step 4: Run** `pnpm --filter @haccp/web exec vitest run src/features/records-report/lib/pdf` — expected PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(records): paginate journals so rows and dates stay whole"`

---

### Task 6: Fit ladder and layout benchmark

**Files:**
- Create: `lib/pdf/journal-layout.ts`, `lib/pdf/journal-layout.test.ts`, `lib/pdf/journal-layout.bench.test.ts`

**Interfaces:**
- Consumes: `spillOversized`, `layoutTable`, `layoutCards`, `paginate`, `wrapText`, `pageBody`.
- Produces:

```ts
export type PlannedJournal = { layout: JournalLayout; titleLines: string[]; titleH: number; runningLines: string[]; runningH: number; pages: PageBlock[][] };
export type PlanOptions = { title: string; running: string; signOff: boolean }; // running = "Journal name · context", bold part is the name
export function planJournal(table: PdfTable, options: PlanOptions): PlannedJournal;
```

Title: 18pt bold, wrapped to the body width, `titleH = lines × 25.5 + 9 × 1.4 + 3 + 14` (subtitle line included). Running line: 8pt, wrapped to the body width, `runningH = lines × 8 × 1.4 + 8.8`. Ladder (spec, "Fit ladder"): try `layoutTable(spilled8_5, "portrait", 8.5)` and `"landscape"`; if any fit, paginate each and choose fewer pages, then lower `avgLines` when the difference exceeds 0.25, else portrait. Else `layoutTable(spilled7_5, "landscape", 7.5)`. Else `layoutCards(spilled8_5)`. Stop at the first rung that produced a layout; paginate only candidates of that rung.

- [ ] **Step 1: Write the failing tests in `lib/pdf/journal-layout.test.ts`**

```ts
const plan = (doc: JournalDocument) =>
  planJournal(journalTable(doc, TEST_LABELS), { title: doc.name, running: `${doc.name} · Месарница`, signOff: true });

it("prints a one-field grid in portrait", () => {
  const p = plan(gridDocument({ times: 3, days: 12, blocks: 1 }));
  expect([p.layout.mode, p.layout.orientation, p.layout.m.size]).toEqual(["table", "portrait", 8.5]);
  expect(p.pages).toHaveLength(1);
});
it("prints a six-field log in landscape", () => { /* logDocument({ fields: 6, days: 10, rowsPerDay: 2 }) → table, landscape, 8.5 */ });
it("drops to 7.5pt for a twelve-field log", () => { /* fields 12 → table, landscape, 7.5 */ });
it("falls back to cards at the builder's limits", () => {
  const p = plan(logDocument({ fields: 50, days: 2, rowsPerDay: 1, labelLength: 200 }));
  expect(p.layout.mode).toBe("cards");
});
it("prefers portrait on a tie", () => { /* a 2-field log of 3 rows fits both on 1 page with similar rows → portrait */ });
it("wraps a 200-character journal name in the title and the running line", () => {
  /* name "Дневник ".repeat(25).slice(0,200): titleLines.length > 1, runningLines.length > 1, every line ≤ body width */
});
```

The two benchmark budgets (layout 5 s, full render 20 s, for 5000 rows on a dev machine) are planning calls, not from the spec; Simeon can change them.

`journal-layout.bench.test.ts` runs only when `PDF_BENCH=1` (`describe.skipIf(!process.env.PDF_BENCH)`): build 10 log documents totalling 5000 rows (6 fields, 25 days, 20 rows per day each), time `planJournal` for all, `console.log` the milliseconds, and assert under 5000ms.

- [ ] **Step 2: Run to see them fail** — `pnpm --filter @haccp/web exec vitest run src/features/records-report/lib/pdf/journal-layout.test.ts`, expected FAIL.
- [ ] **Step 3: Implement `planJournal`.**
- [ ] **Step 4: Run the tests** — `pnpm --filter @haccp/web exec vitest run src/features/records-report/lib/pdf`, expected PASS.
- [ ] **Step 5: Run the layout benchmark**

Run: `PDF_BENCH=1 pnpm --filter @haccp/web exec vitest run src/features/records-report/lib/pdf/journal-layout.bench.test.ts`
Expected: PASS with the logged time under 5000ms. If it fails after the measurement cache and first-rung stop are in place, **stop and report the numbers to Simeon** (spec, "Performance") — do not lower `RECORDS_PRINT_MAX_ROWS` or weaken the layout.

- [ ] **Step 6: Commit** — `git commit -m "feat(records): choose each journal's orientation and size from content"`

---

### Task 7: Draw the planned pages

**Files:**
- Create: `components/pdf/pdf-theme.ts`, `components/pdf/pdf-fragments.tsx`, `components/pdf/journal-pdf.bench.test.ts`
- Modify: `components/pdf/journal-pdf.tsx` (rewrite drawing), `components/pdf/journal-pdf.test.ts`, `lib/pdf/labels.ts` (`continued`), `apps/web/messages/en.json` + `bg.json` (`RecordsReportPage.journal.continued`), `apps/web/src/app/[locale]/records/print/pdf/route.ts`

**Interfaces:**
- Consumes: `planJournal`, `journalTable`, `deviationsTable`, all layout types, `PDF_FONT_FAMILY`.
- Produces: `renderJournalPdf(props: JournalPdfProps): Promise<Buffer>` (same name) with

```ts
export type JournalPdfProps = { labels: JournalPdfLabels; context: string; documents: JournalDocument[]; deviations: DeviationRow[] | null };
```

`organization` and `generatedAt` are dropped (the footer no longer prints them; `context` already carries the organization). `JournalPdfLabels` gains `continued: string` and loses `title` and `position` if nothing else reads them (grep; `documentTitle` stays). Messages: `"continued": "continued"` / `"continued": "продължение"`; delete `journal.position` from both files only if no other code uses it.

Drawing rules (spec, "Page furniture", "Visual style", "react-pdf traps"):
- One `<Page>` per planned page, orientation from the layout, padding `PAGE_PAD`, font family `PDF_FONT_FAMILY`.
- Footer `fixed`, absolute at bottom 20 / left 40 / right 40, hairline `#d6e1da` above: `labels.brand` (8.5pt bold `#14764a`) left, `labels.page(n, total)` (7.5pt muted) right, `total` = this journal's page count.
- Body: a single `<View style={{ height: pageBody(o).h - 2 }} wrap={false}>` holding the blocks.
- `title`: title lines 18pt bold at 25.5pt each, then `` `${context} · ${entryCount(total)}` `` 9pt muted. `running`: wrapped lines, name bold `#0a0a0a`, rest muted. `signOff`: today's two rules.
- Table fragment: 0.75pt `#d6e1da` frame radius 6; heading 11pt bold on white with `·  norm` 9.5pt semibold `#14764a` and `labels.continued` 8pt muted when continued, aside right in 8pt muted; header fill `#e0f7e9`, text `#104f32`, norms `#14764a`, norm note under it; rows white, 0.5pt rule `#d6e1da` (`#e9efeb` before a `repeat` row); sub rows `#f1faf5` bold `#104f32`; a lead cell of a `repeat` row is blank unless it opens the fragment; a continuation row draws only its notes.
- Each wrapped line is its own row-direction `View` of height `lineH` holding a `Text` with `flexShrink: 0` and `lineHeight: 1.36`. Tones and icons as the spec's table; `sub` draws 1.5pt smaller, muted.
- Notes: white block, 0.5pt outline (`#e3a9a9` action, `#c9cdca` other), 2pt left rule (`#c10007` action, `#b1c3b8` other), label semibold (`#8f0005` action, else `#0a0a0a`), fail tone `#c10007` semibold.
- Cards: per the Task 4 geometry, cards separated by 0.75pt `#b1c3b8`.
- Empty period: one page with `empty.title`, context, `empty.description`, footer. Deviations: `planJournal(deviationsTable(...), { title: deviationsTitle, running: …, signOff: false })`, or `deviationsEmpty` text when there are none.

- [ ] **Step 1: Rewrite the render tests in `journal-pdf.test.ts`**

Use `fixtures.ts`. Count pages with `/\/Type \/Page\b/g`, read orientation from each page's `/MediaBox` (landscape when width > height).

```ts
it.each([
  ["one-field grid", () => gridDocument({ times: 3, days: 12, blocks: 1 })],
  ["checklist with areas", () => checklistDocument({ questions: 4, dates: 3, areas: 2, itemsPerArea: 5 })],
  ["six-field log", () => logDocument({ fields: 6, days: 10, rowsPerDay: 2 })],
  ["twelve-field log", () => logDocument({ fields: 12, days: 5, rowsPerDay: 2 })],
  ["twenty-field log", () => logDocument({ fields: 20, days: 3, rowsPerDay: 2 })],
])("renders the %s with the planned pages and orientation", async (_, make) => {
  const doc = make();
  const planned = planJournal(journalTable(doc, TEST_LABELS), { title: doc.name, running: doc.name, signOff: true });
  const raw = (await renderJournalPdf({ labels: TEST_LABELS, context: "Месарница", documents: [doc], deviations: null })).toString("latin1");
  expect(raw.match(/\/Type \/Page\b/g)).toHaveLength(planned.pages.length);
  expect(mediaBoxes(raw).every((box) => (box.w > box.h) === (planned.layout.orientation === "landscape"))).toBe(true);
}, 60_000);
it("embeds Cyrillic, ≤ and the spill arrow", async () => { /* the three font subsets appear as /FontFile entries (latin, cyrillic, math) for a doc with a "≤" norm and a spilled cell */ });
it("prints oversized answers without adding unplanned pages", async () => { /* 2000-char answer + 30×200-char multi-select joined answer: page count equals planned */ });
it("prints a page saying so when the period has no records", async () => { /* 1 page */ });
it("prints the deviations after the journals", async () => { /* deviations of 3 rows: pages = journal pages + planned deviation pages */ });
```

`journal-pdf.bench.test.ts` (`PDF_BENCH=1` only): render the Task 6 benchmark's 5000 rows, log ms and page count, assert under 20000ms.

- [ ] **Step 2: Run to see them fail** — `pnpm --filter @haccp/web exec vitest run src/features/records-report/components/pdf`, expected FAIL (props and page counts differ).
- [ ] **Step 3: Implement `pdf-theme.ts`, `pdf-fragments.tsx`, rewrite `journal-pdf.tsx`, add the `continued` label and messages, update the route** (drop `organization`/`generatedAt`, add `continued: t("journal.continued")`; remove `formatRecordInstant` import if unused).
- [ ] **Step 4: Run the tests** — `pnpm --filter @haccp/web exec vitest run src/features/records-report`, expected PASS.
- [ ] **Step 5: Run the render benchmark**

Run: `PDF_BENCH=1 pnpm --filter @haccp/web exec vitest run src/features/records-report/components/pdf/journal-pdf.bench.test.ts`
Expected: PASS under 20000ms. Over that: stop and report the numbers to Simeon.

- [ ] **Step 6: Look at the pages**

Write the five fixture PDFs plus an oversized-answer one to the scratchpad (a throwaway test or script, not committed), rasterise every page (macOS PDFKit or `qlmanage`), and check by eye: no clipped or overlapping text, white rows, green only on header and area rows, red only for failures, footer brand + page count only, continuation line on pages 2+. Fix and re-run Step 4 for anything wrong.

- [ ] **Step 7: Commit** — `git commit -m "feat(records): draw journal PDFs from the fitted layout"`

---

### Task 8: Verify the branch

**Files:** none new.

- [ ] **Step 1: Remove dead code** — `GRID_PORTRAIT_MAX_TIMES`, `ENTRY_LOG_PORTRAIT_MAX_FIELDS` and `wide` stay (the HTML preview's `@page journal-wide` uses `wide`); delete anything in `journal-pdf.tsx` and its styles no longer referenced. Run `pnpm --filter @haccp/web lint` and fix what it reports in touched files.
- [ ] **Step 2: Check message parity**

Run: `node -e "const f=(o,p='')=>Object.entries(o).flatMap(([k,v])=>typeof v==='object'?f(v,p+k+'.'):[p+k]);const a=f(require('./apps/web/messages/en.json')),b=f(require('./apps/web/messages/bg.json'));console.log(a.length,b.length,a.filter(k=>!b.includes(k)),b.filter(k=>!a.includes(k)))"`
Expected: equal counts, two empty arrays.
- [ ] **Step 3: Full checks**

Run: `pnpm turbo typecheck lint test --filter=@haccp/web...` then `pnpm --filter @haccp/web build` then `pnpm test:discovery`
Expected: all pass; discovery reports no difference.
- [ ] **Step 4: Update CLAUDE.md only if a new trap applies repo-wide** (none expected; the react-pdf traps live in the spec).
- [ ] **Step 5: Commit any fixes** — `git commit -m "chore(records): remove the old journal PDF layout code"` (skip if nothing changed). Offer to push and open the PR (body names the Linear issue and its place in the journals chain; no Claude attribution).
