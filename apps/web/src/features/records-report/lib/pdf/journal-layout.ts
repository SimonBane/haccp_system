import { layoutCards } from "./cards";
import { layoutTable } from "./fit";
import type { PdfFontWeight } from "./fonts";
import { LINE_HEIGHT, pageBody, type Orientation } from "./geometry";
import { flowSegments, measureText, wrapText } from "./measure";
import { paginate, type JournalLayout, type PageBlock } from "./paginate";
import type { PdfTable } from "./table";

export const TITLE = {
  size: 18,
  lineH: 25.5,
  subtitleSize: 9,
  gap: 3,
  after: 14,
};
export const RUNNING = { size: 8, after: 8.8 };

export type RunningSegment = {
  text: string;
  size: number;
  weight: PdfFontWeight;
  muted: boolean;
  x: number;
};

export type PlannedJournal = {
  layout: JournalLayout;
  titleLines: string[];
  subtitleLines: string[];
  titleH: number;
  /** "Journal name · context" on every page after the first, so a loose sheet says what it is. */
  running: RunningSegment[][];
  runningH: number;
  pages: PageBlock[][];
};

export type PlanOptions = {
  title: string;
  subtitle: string;
  running: { name: string; context: string };
  signOff: boolean;
};

function plan(layout: JournalLayout, options: PlanOptions): PlannedJournal {
  const width = pageBody(layout.orientation).w;
  const titleLines = wrapText(options.title, width, TITLE.size, 700);
  const subtitleLines = wrapText(
    options.subtitle,
    width,
    TITLE.subtitleSize,
    400,
  );
  const titleH =
    titleLines.length * TITLE.lineH +
    subtitleLines.length * TITLE.subtitleSize * LINE_HEIGHT +
    TITLE.gap +
    TITLE.after;
  const running = flowSegments(
    [
      {
        text: options.running.name,
        size: RUNNING.size,
        weight: 700 as const,
        muted: false,
      },
      {
        text: `· ${options.running.context}`,
        size: RUNNING.size,
        weight: 400 as const,
        muted: true,
      },
    ],
    width,
    measureText(" ", RUNNING.size, 400),
  );
  const runningH = running.length * RUNNING.size * LINE_HEIGHT + RUNNING.after;
  return {
    layout,
    titleLines,
    subtitleLines,
    titleH,
    running,
    runningH,
    pages: paginate(layout, { titleH, runningH, signOff: options.signOff }),
  };
}

const ORIENTATIONS: Orientation[] = ["portrait", "landscape"];

/** 8.5pt on the orientation with fewer pages (then shorter rows, then portrait); else 7.5pt; else cards. */
export function planJournal(
  table: PdfTable,
  options: PlanOptions,
): PlannedJournal {
  const normal = ORIENTATIONS.flatMap((orientation) => {
    const layout = layoutTable(table, orientation, 8.5);
    return layout ? [plan(layout, options)] : [];
  });
  if (normal.length > 0) {
    return normal.sort((a, b) => {
      const lines =
        a.layout.mode === "table" && b.layout.mode === "table"
          ? a.layout.avgLines - b.layout.avgLines
          : 0;
      return (
        a.pages.length - b.pages.length || (Math.abs(lines) > 0.25 ? lines : 0)
      );
    })[0]!;
  }
  const dense = layoutTable(table, "landscape", 7.5);
  return plan(dense ?? layoutCards(table), options);
}
