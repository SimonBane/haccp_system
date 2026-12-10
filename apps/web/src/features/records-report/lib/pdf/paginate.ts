import type { CardLayout } from "./cards";
import {
  noteHeight,
  notesHeight,
  type LaidCard,
  type LaidItem,
  type LaidNote,
  type LaidRow,
  type LaidSection,
  type TableLayout,
} from "./fit";
import {
  FRAME,
  NOTE,
  SECTION_GAP,
  SIGN_OFF_H,
  pageBody,
  type Metrics,
} from "./geometry";

export type JournalLayout = TableLayout | CardLayout;

export type PageBlock =
  | { type: "title" }
  | { type: "running" }
  | {
      type: "fragment";
      section: LaidSection;
      items: LaidItem[];
      continued: boolean;
    }
  | { type: "gap" }
  | { type: "signOff" };

export type PaginateOptions = {
  titleH: number;
  runningH: number;
  signOff: boolean;
};

type Entry = LaidRow | LaidCard;

const CARD_FRAME = 7 + 4 + 4;

function cardCellsH(card: LaidCard, leadLineH: number): number {
  if (card.lead.length === 0 && card.grid.length === 0) return 0;
  return (
    CARD_FRAME +
    card.lead.length * leadLineH +
    card.grid.reduce((sum, row) => sum + row.h, 0)
  );
}

/** The least of an entry a page must hold to start it there. */
function smallestHead(item: Entry, m: Metrics, leadLineH: number): number {
  if (item.kind === "card" && item.grid.length > 0) {
    return cardCellsH({ ...item, grid: item.grid.slice(0, 1) }, leadLineH);
  }
  return (
    item.cellsH +
    (item.notes.length > 0 ? noteHeight(1, m) + NOTE.top + NOTE.bottom : 0)
  );
}

/** The part of an entry that fits `room`, and the rest as a continuation without its lead. */
export function splitEntry(
  item: Entry,
  room: number,
  layout: JournalLayout,
): [Entry, Entry] {
  const { m } = layout;
  const leadLineH = layout.mode === "cards" ? layout.leadLineH : 0;

  if (item.kind === "card" && item.grid.length > 0) {
    let available =
      room -
      cardCellsH({ ...item, grid: [] }, leadLineH) -
      (item.lead.length === 0 ? CARD_FRAME : 0);
    let taken = 0;
    while (taken < item.grid.length && item.grid[taken]!.h <= available) {
      available -= item.grid[taken]!.h;
      taken += 1;
    }
    if (taken < item.grid.length) {
      const head = {
        ...item,
        grid: item.grid.slice(0, Math.max(taken, 1)),
        notes: [],
      };
      const rest = {
        ...item,
        lead: [],
        grid: item.grid.slice(Math.max(taken, 1)),
      };
      const headH = cardCellsH(head, leadLineH);
      const restH = cardCellsH(rest, leadLineH);
      return [
        { ...head, cellsH: headH, h: headH },
        {
          ...rest,
          cellsH: restH,
          h: restH + notesHeight(rest.notes),
          continuation: true,
        },
      ];
    }
  }

  let available = room - item.cellsH - NOTE.top - NOTE.bottom;
  const head: LaidNote[] = [];
  const tail: LaidNote[] = [];

  for (const note of item.notes) {
    if (tail.length > 0) {
      tail.push(note);
      continue;
    }
    const gap = head.length === 0 ? 0 : NOTE.gap;
    if (note.h + gap <= available) {
      head.push(note);
      available -= note.h + gap;
      continue;
    }
    const fit = Math.floor((available - gap - noteHeight(0, m)) / m.noteLineH);
    // A label never ends a page alone: some of the text goes with it.
    if (fit >= 1 && fit > note.labelLines) {
      head.push({
        ...note,
        lines: note.lines.slice(0, fit),
        h: noteHeight(fit, m),
      });
      const rest = note.lines.slice(fit);
      tail.push({
        ...note,
        label: null,
        labelLines: 0,
        lines: rest,
        h: noteHeight(rest.length, m),
      });
    } else {
      tail.push(note);
    }
  }

  const first = { ...item, notes: head, h: item.cellsH + notesHeight(head) };
  const rest =
    item.kind === "row"
      ? { ...item, cells: item.cells.map(() => null), repeat: true }
      : { ...item, lead: [], grid: [] };
  return [
    first,
    {
      ...rest,
      notes: tail,
      cellsH: 0,
      h: notesHeight(tail),
      continuation: true,
    },
  ];
}

/** A row shows its day's date unless an earlier row in the same fragment already drew it. */
export function showsLead(items: LaidItem[], index: number): boolean {
  const item = items[index];
  if (item?.kind !== "row" || !item.repeat) return true;
  return !items
    .slice(0, index)
    .some((each) => each.kind === "row" && each.cellsH > 0);
}

/** Pages are decided here: cells stay whole, a date that fits a page stays whole, headers repeat. */
export function paginate(
  layout: JournalLayout,
  options: PaginateOptions,
): PageBlock[][] {
  const pageH = pageBody(layout.orientation).h - 2;
  const { m } = layout;
  const leadLineH = layout.mode === "cards" ? layout.leadLineH : 0;
  const pages: PageBlock[][] = [[{ type: "title" }]];
  let y = options.titleH;
  let fresh = true;

  const page = () => pages.at(-1)!;
  const newPage = () => {
    pages.push([{ type: "running" }]);
    y = options.runningH;
    fresh = true;
  };

  const all = layout.sections.flatMap((section) => section.items);
  const last = all.at(-1);
  const signOff = options.signOff ? SIGN_OFF_H : 0;

  layout.sections.forEach((section, sectionIndex) => {
    const { items } = section;
    const headRoom = section.headingH + section.headerH + 2 * FRAME;
    const body = pageH - options.runningH - headRoom;
    if (body <= 0)
      throw new Error("A section's header leaves no room for its entries.");

    /** What must stay together from this item on: an area with its first row, a day's rows. */
    const need = (index: number): number => {
      const item = items[index]!;
      let end = index;
      const leads =
        item.kind === "sub" || (item.kind === "row" && item.fullWidth);
      if (leads && items[index + 1]) end = index + 1;
      const start = items[end]!;
      if (start.kind === "row" && !start.repeat) {
        let stop = end;
        let h = items
          .slice(index, end + 1)
          .reduce((sum, each) => sum + each.h, 0);
        while (true) {
          const next = items[stop + 1];
          if (!next || next.kind !== "row" || !next.repeat) break;
          stop += 1;
          h += next.h;
        }
        if (h <= body) end = stop;
      }
      let h = items
        .slice(index, end + 1)
        .reduce((sum, each) => sum + each.h, 0);
      if (options.signOff && items[end] === last) h += signOff;
      else if (options.signOff && items[end + 1] === last && last)
        h += last.h + signOff;
      return Math.min(h, body);
    };

    let fragment: Extract<PageBlock, { type: "fragment" }>;
    const open = (continued: boolean) => {
      fragment = { type: "fragment", section, items: [], continued };
      if (page().at(-1)?.type === "fragment") page().push({ type: "gap" });
      page().push(fragment);
      y += headRoom;
      fresh = false;
    };
    // An empty fragment moves with its entry rather than print a header with nothing under it.
    const breakPage = () => {
      const empty = fragment.items.length === 0;
      const continued = !empty || fragment.continued;
      if (empty) {
        page().pop();
        if (page().at(-1)?.type === "gap") page().pop();
      }
      newPage();
      open(continued);
    };
    const roomAfterBreak = () => pageH - y < body;

    const whole =
      headRoom +
      items.reduce((sum, item) => sum + item.h, 0) +
      (sectionIndex === layout.sections.length - 1 ? signOff : 0);
    if (!fresh) {
      if (whole <= pageH - options.runningH) {
        if (y + whole > pageH) newPage();
      } else if (items.length > 0 && y + headRoom + need(0) > pageH) {
        newPage();
      }
    }
    open(false);

    items.forEach((original, index) => {
      const first = fragment.items.length === 0;
      if (
        original.kind !== "sub" &&
        (original.h > body || (first && y + original.h > pageH))
      ) {
        // Taller than the room left: its notes or pair rows continue under the repeated header.
        let item: Entry = original;
        while (y + item.h > pageH) {
          if (y + smallestHead(item, m, leadLineH) > pageH && roomAfterBreak())
            breakPage();
          if (y + item.h <= pageH) break;
          const [head, rest] = splitEntry(item, pageH - y, layout);
          if (y + head.h > pageH || rest.h >= item.h) {
            throw new Error("An entry cannot be split to fit a page.");
          }
          fragment.items.push(head);
          y += head.h;
          breakPage();
          item = rest;
        }
        fragment.items.push(item);
        y += item.h;
        return;
      }

      const repeat = original.kind === "row" && original.repeat;
      const required =
        first && original.kind !== "sub"
          ? original.h
          : repeat
            ? original.h
            : need(index);
      if (y + required > pageH && (!first || roomAfterBreak())) breakPage();
      fragment.items.push(original);
      y += original.h;
    });
    y += SECTION_GAP;
  });

  if (options.signOff) {
    if (y - SECTION_GAP + SIGN_OFF_H > pageH) newPage();
    page().push({ type: "signOff" });
  }
  return pages;
}
