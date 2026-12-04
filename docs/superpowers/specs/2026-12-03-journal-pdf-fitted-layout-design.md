# Journal PDF: content-fitted layout — design

Follows `2026-11-25-inspection-journals-design.md`. Changes only how the journal PDF is laid out and
styled; the journal model, the shape rule and the data stay as they are.

## Intent

Customers build their own forms, so the PDF cannot know how many fields a journal has or how long
their labels and answers are. Today's renderer gives every form field an equal share of a fixed
percentage grid, so a 6-field goods-in log gets one-word-per-line headers, answers that overlap
their neighbours, and rows that split across pages. Printed journals go into a binder an inspector
reads; they must look deliberate for any form a customer can build.

## Goals

- No text is ever clipped, overlapped or dropped, for any form the builder allows (up to
  `FORM_MAX_FIELDS` = 50 fields, 200-character labels).
- Column widths follow what the columns hold, measured with the fonts the PDF embeds.
- The page orientation and type size are chosen per journal from its content, never configured.
- Page breaks fall where a reader expects them: never inside a row, a day's entries together, a
  date or item that fits a page never split.
- More room for records: no top header; the footer carries only the brand and the page count.
- One visual language: white rows, pale green only on the column header and area rows, red only for
  failures.

## Non-goals

- The on-screen HTML preview (`journal-table.tsx` and siblings). It reflows in a browser and is not
  what gets filed. It keeps working from the same journal model.
- The shape rule (grid / checklist / entry log) and `toJournalDocuments`.
- Any setting, per-org or per-form, for orientation, columns, colours or density.
- Sign-off workflow, form codes, archive (later phases of the journals spec).

## Anti-goals

- A layout option the admin must understand to get a readable printout.
- Shrinking type until it fits. 7.5pt is the floor; past that the layout changes instead.
- Truncating answers with "…". A compliance record prints in full.

## Constraints

- `@react-pdf/renderer` 4.9.0 in the existing Node route handler
  (`app/[locale]/records/print/pdf/route.ts`). No headless browser.
- Fonts are the fontsource Noto Sans latin / cyrillic / math subsets read from disk. Measuring needs
  the same files, opened with `fontkit`, which is only a transitive dependency today: add it to
  `apps/web` as a direct dependency at the version `@react-pdf/font` resolves, so measurement and
  rendering shape text identically.
- `next.config.ts` traces only the 400 and 700 weights for the PDF route, while the renderer
  registers 600 too. The tracing glob must cover every weight the layout measures and draws (400,
  600, 700). Treat the missing 600 as a bug to confirm and fix in this work.
- Every printed word arrives translated through `JournalPdfLabels`; new strings go in both
  `messages/en.json` and `messages/bg.json`.

## Approaches

1. **Tune the existing renderer** — weighted percentage widths, per-shape tweaks, re-enable
   hyphenation. Cheap, but react-pdf still decides line breaks and page breaks after we have chosen
   widths, so we cannot know a row's height or guarantee a break point. Fails again on the next
   unusual form.
2. **Measure, then lay out ourselves (chosen)** — measure text with the embedded fonts, break lines
   ourselves, derive column widths and row heights, paginate as a pure function, and have react-pdf
   only draw boxes at known sizes. More code, but every guarantee in Goals becomes a testable
   property of pure functions. Proven by a spike on five samples (1-field grid, 4-question
   checklist, 6-, 12- and 20-field logs).
3. **Headless Chromium printing the HTML** — the browser's table layout is good, but this was
   already rejected in the journals spec (bundle size, cold start, auth hop), and CSS print still
   gives weak control over page breaks.

Simeon picked 2 after seeing the spike's before/after pages.

## Design

### Pipeline

```
JournalDocument ──adapter──▶ generic table ──fit──▶ layout ──paginate──▶ pages ──draw──▶ PDF
   (unchanged)     per shape    columns,       widths, wrapped    blocks per     react-pdf,
                                sections,      lines, heights     page           fixed sizes
                                rows, notes
```

Everything left of "draw" is pure and synchronous, lives in `features/records-report/lib/`
(suggested: `pdf-measure.ts`, `pdf-table.ts` for the adapters, `pdf-layout.ts`), and is unit
tested without rendering. `journal-pdf.tsx` shrinks to drawing.

### Generic table

All three shapes and the deviations page map to one model:

- **columns**: header, `kind` (`lead` = date/time/item/result/by, `field` = a form field), optional
  right alignment (numeric), bold, muted, `grows`.
- **sections**: an optional heading (title, norm, aside), optional per-column norms, and items.
- **items**: a `row` (cells with text and a tone: fail, struck, missed, open, done, failed, voided,
  muted; `repeat` when it continues the previous row's day; optional indent) or a `sub` row (an
  area name in a checklist).
- **notes** under a row, full width: the corrective action, a multiline text answer, a voided
  marker.

Adapters:

| Shape | Columns | Section | Notes |
|---|---|---|---|
| Readings grid | date · one per check time (right-aligned) · by | per item, heading = item name + norm | corrective action per failed time, voided times |
| Daily checklist | item · one per question · result · by | per date and time, aside = sheet summary; area `sub` rows | corrective action, voided |
| Entry log | date · time · one per field · by | per item when there is one; norms under the column headers | multiline text fields, corrective action, voided |
| Deviations | date · time · task · what failed · by | none | corrective action |

Rules the adapters apply:

- **No corrective-action column.** It was empty on almost every row. The action prints as a note
  under the failed row. A failed row with no action prints the "no action recorded" label in red.
- **Multiline text fields are notes, not columns**; a dash-only or empty answer prints nothing.
- **Recorder names are "И. Фамилия"** (initial + surname, non-breaking), in every table. A grid row
  lists each distinct recorder once. *(My call — confirm with the partner that initials are
  acceptable on a filed journal.)*
- Missed and open checks print their status tag in the first field column; voided entries are
  struck through with a muted "voided" note; a late entry adds the late suffix as a small second
  line under its time or result. These follow today's renderer; the spike did not sample them, so
  the builder verifies each with a fixture.

### Measuring and line breaking

- `measure(text, size, weight)`: sum of fontkit advance widths, shaped per font run using the same
  fallback order as the PDF (latin → cyrillic → math), cached per string and weight.
- `wrapText(text, maxWidth, size, weight, firstIndent)`: break on spaces; a word that still does
  not fit breaks after `-` or `/` (lot numbers, double surnames), then per character. Explicit
  newlines are kept. 0.5pt safety margin.
- The renderer draws one fixed-height box per line we broke and never lets react-pdf re-wrap
  (`flexShrink: 0`, hyphenation callback stays disabled).

### Fitting columns

For each column at a given type size:

- **min** = widest unbreakable piece in its header, cells and norm (a token wider than 84pt may
  break inside itself and counts only up to 84pt) + padding.
- **ideal** = widest whole cell line, capped at 190pt; a header's ideal is about 56% of its full
  width, so a long label wraps to two lines rather than stretching a column of short values.

Then: if the minimums do not fit the page, this page and size fail. If the ideals fit, spare width
goes to the `field` and `grows` columns in proportion. Otherwise each column gets its minimum plus
a proportional share of what is left.

A fitted layout is rejected when a header needs more than 3 lines, or more than 10% of rows need
more than 3 lines.

### Fit ladder (per journal)

1. Portrait and landscape at 8.5pt. Of those that fit, take the one with fewer pages; on a tie,
   the one with noticeably shorter rows (average lines differ by more than 0.25), else portrait.
2. Landscape at 7.5pt.
3. **Cards**: one block per entry, portrait — date, time and recorder on a lead line, then
   label-over-value pairs three across, notes underneath. A field costs a pair, not a column, so
   any form fits.

Spike results: 1-field grid → portrait, 1 page; 4-question checklist → portrait, 3 pages; 6-field
log → landscape, 3 pages; 12-field log → landscape 7.5pt, 1 page; 20-field log → cards, 3 pages.

Card geometry (from the spike): 8.5pt values, 7pt semibold muted labels, 9pt inner padding, 14pt
between pairs, pair width = (page width − 2 × 9 − 2 × 14) / 3; lead line is the date one point
larger and bold, then time and recorder muted; each pair row is as tall as its tallest pair plus
6pt; cards are separated by a 0.75pt `#b1c3b8` rule inside the section frame. A norm prints after
the label ("Label · ≤ 4 °C"). Tones and notes draw as in tables.

This replaces `JournalDocument.wide` and `ENTRY_LOG_PORTRAIT_MAX_FIELDS` for the PDF. Whether the
HTML preview still needs them is the builder's call.

### Pagination

A pure function from a layout to a list of pages, each a list of blocks (title, continuation line,
table fragment, sign-off). Rules, in priority order:

1. A row and its notes never split.
2. A section (a date-and-time sheet, an item's block) that fits on one page is never split: if it
   does not fit in what is left, it starts a new page. So a checklist prints one date per sheet
   when a date fills most of a page, and packs several when they are short.
3. Within a section that must split: a day's rows stay together when they fit a page; an area
   `sub` row stays with its first row; the last row is not stranded alone with the sign-off.
4. Every fragment repeats the section heading and column header; a continued fragment says
   "(continued)" after the heading.
5. The sign-off lines stay on the page with the last rows.
6. A note taller than what a page can hold splits at a line boundary, continuing on the next page
   under the repeated headers. The spike does not do this; it must not overflow or drop text.

### Oversized content *(my call)*

Answers can be far longer than a cell: a text answer up to 2000 characters, a multi-select joining
up to 30 labels, the deviations "what failed" cell, a choice field's norm listing every passing
option. Rule 1 holds because such content leaves the grid before fitting:

- A cell that would need more than 6 lines at the column's capped ideal width (190pt) prints as a
  note under its row, labelled with the field's name, and the cell shows "↓". Rule 6 then covers
  it. The same applies to a value in a card pair.
- A norm that would need more than 3 lines in its column is left out of the header and printed
  once per section as a note line under the section heading ("Норма — Field: …"); in cards it is
  not appended to the pair label.
- A column header is at most a 200-character label; if it needs more than 3 lines the layout is
  rejected and the ladder moves on, ending at cards, where a label wraps freely.

### Page furniture

- **No top header.** Top padding 20pt, matching the gap under the footer; sides 40pt.
- **First page of a journal**: journal name (18pt bold, wraps), then "Organization · Location ·
  Period · N entries" in muted 9pt.
- **Pages 2+**: one 8pt line, "**Journal name** · Organization · Location · Period", so a loose
  sheet still says what it is. *(My addition — it costs 20pt and replaces what the old footer
  carried.)*
- **Footer**: brand on the left (bold, primary green), "Page X of Y" on the right, above a hairline.
  Nothing else. The page count is per journal, since each journal is filed separately.
- **Sign-off**: "Checked by" and "Signature / date" rules after the last row, as today.
- Empty-period page and deviations page use the same title and footer.
- Landscape sheets use the same margins as portrait. If binders punch landscape sheets on the top
  edge, the top margin needs to grow; open question for the partner, not blocking.

### Visual style

Type: 8.5pt body (7.5pt in the dense step), headers 1pt smaller in semibold, line height 1.4× the
size. Section heading 11pt bold on white with the norm inline in green ("Хладилник 1 · Норма
≤ 4 °C"), not a dark band.

| Element | Fill | Text |
|---|---|---|
| Data row | white (no zebra) | `#0a0a0a`; recorder and time muted `#6b6b6b` |
| Column header | `#e0f7e9` | `#104f32` semibold; norms `#14764a` |
| Area `sub` row | `#f1faf5` | `#104f32` bold |
| Table frame / row rules | — | `#d6e1da` 0.75pt frame, 0.5pt rules; `#e9efeb` between rows of the same day |
| Failed value | `#fbdcdc` chip | `#c10007` bold |
| Corrective action note | white, 0.5pt `#e3a9a9` outline, 2pt `#c10007` left rule | label `#8f0005` semibold, text `#0a0a0a` |
| Other notes | white, 0.5pt `#c9cdca` outline, 2pt `#b1c3b8` left rule | label semibold |
| Missed tag | `#f5e2c0` | `#8a5a00` |
| Open tag | `#ececec` | muted |
| Result marks | — | check `#0d8a4f`, failed `#c10007`, voided muted |

Notes sit 2pt under their row's cells and 6pt above the next rule, indented to the first data
column (16pt in a checklist).

### react-pdf traps the spike hit

- Text in a box shorter than the font's natural line height is silently dropped: keep line boxes
  at 1.4× size, set `lineHeight: 1.36` explicitly (the math font is taller), and add 1pt to a row
  for its border.
- Page content goes in one `wrap={false}` View of the page-body height; `wrap={false}` on the Page
  itself shrinks the page to its content.
- The footer must be `fixed` or react-pdf pushes it to an extra page.

## Performance *(my call)*

The route allows `RECORDS_PRINT_MAX_ROWS` = 5000 rows, and the spike only rendered 1–3 page
samples. A report at the cap must render inside the route's function limit, so the first build
task after the pure layout exists is a benchmark at 5000 rows across several journals. To keep it
cheap: decide which rungs fit from column fitting alone and paginate only those; stop the ladder
at the first rung that fits; cache measurements per string, size and weight. If the benchmark
still fails, stop and bring the numbers back rather than lowering the cap or the quality silently.

## Testing

- Unit (pure): `wrapText` (spaces, hyphen/slash pieces, per-character, newlines, first-line
  indent); column fitting (min/ideal, spare width, rejection rules); the ladder choosing each rung;
  pagination rules 1–6; each adapter, including missed, open, voided, late and no-action rows.
- Property-style: for generated forms up to the builder's limits (50 fields, 200-character labels,
  long unbroken tokens, Cyrillic), every wrapped line is no wider than its column and every page's
  blocks sum to no more than the page body.
- Render: extend `journal-pdf.test.ts` with fixtures built in the repo, one per ladder rung
  (1-field grid, 4-question checklist with areas, 6-, 12- and 20-field logs, Bulgarian text): each
  renders with the orientation and mode the ladder chose and the page count pagination computed,
  Cyrillic and `≤` glyphs embed, and the empty-period and deviations pages still render. The page
  counts quoted above belong to the spike's data and are not test expectations.
- Oversized content: a 2000-character answer, a 30-option multi-select and an over-long norm each
  print in full with no row taller than a page.
- The existing `journal-document` and `journal-layouts` tests should pass untouched, since the
  model does not change.

## Left to the builder

- File and function names, and how the generic table is typed.
- Exact spacing constants where the spike's values look off on a real print.
- The 4-across card variant for landscape exists in the spike but the ladder never picks it; drop
  it unless a case appears.
- Whether to keep `wide` / `ENTRY_LOG_PORTRAIT_MAX_FIELDS` for the HTML preview.
- How the entry-log adapter learns a field is multiline (the column model does not carry it today).
- The spike is throwaway code in a session temp folder and may be gone; this document is meant to
  stand without it. Rebuild with types and tests.

## Open questions (not blocking)

- Initial + surname for recorders: acceptable to inspectors?
- Landscape sheets: punched on the long top edge in practice?
