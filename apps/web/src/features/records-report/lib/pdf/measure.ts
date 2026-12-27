import { readFileSync } from "node:fs";
import { create, type Font } from "fontkit";
import {
  PDF_FONT_SCRIPTS,
  PDF_FONT_WEIGHTS,
  pdfFontFile,
  type PdfFontWeight,
} from "./fonts";

let fonts: Map<PdfFontWeight, Font[]> | null = null;

function fontsFor(weight: PdfFontWeight): Font[] {
  fonts ??= new Map(
    PDF_FONT_WEIGHTS.map((each) => [
      each,
      PDF_FONT_SCRIPTS.map((script) => {
        const font = create(readFileSync(pdfFontFile(script, each)));
        if (!("layout" in font))
          throw new Error(`Not a single font: ${script}`);
        return font;
      }),
    ]),
  );
  return fonts.get(weight)!;
}

export const MEASURE_CACHE_LIMIT = 50_000;
const widths = new Map<string, number>();

export function measureCacheSize(): number {
  return widths.size;
}

/** Width in em, shaped per font run the way react-pdf falls back per glyph. */
function advance(text: string, weight: PdfFontWeight): number {
  const key = `${weight}|${text}`;
  const hit = widths.get(key);
  if (hit !== undefined) return hit;

  const candidates = fontsFor(weight);
  let total = 0;
  let run = "";
  let runFont: Font | null = null;
  const flush = () => {
    if (run !== "" && runFont) {
      total += runFont.layout(run).advanceWidth / runFont.unitsPerEm;
    }
    run = "";
  };
  for (const char of text) {
    const font: Font =
      char === " " && runFont
        ? runFont
        : (candidates.find((each) =>
            each.hasGlyphForCodePoint(char.codePointAt(0)!),
          ) ?? candidates[0]);
    if (font !== runFont) flush();
    runFont = font;
    run += char;
  }
  flush();
  // Reports differ in what they hold, so a warm server would otherwise keep every string it ever saw.
  if (widths.size >= MEASURE_CACHE_LIMIT) widths.clear();
  widths.set(key, total);
  return total;
}

export function measureText(
  text: string,
  size: number,
  weight: PdfFontWeight,
): number {
  return advance(text, weight) * size;
}

/** Break opportunities inside a word: after a hyphen or slash, as a lot number reads. */
export function breakPieces(word: string): string[] {
  return word.match(/[^\-/]+[\-/]*|[\-/]+/g) ?? [word];
}

function breakByChar(
  piece: string,
  maxWidth: number,
  size: number,
  weight: PdfFontWeight,
): string[] {
  const out: string[] = [];
  let line = "";
  for (const char of piece) {
    if (line !== "" && measureText(line + char, size, weight) > maxWidth) {
      out.push(line);
      line = char;
    } else line += char;
  }
  if (line !== "") out.push(line);
  return out;
}

/** Our own line breaking, so a drawn line is never wider than its column. */
export function wrapText(
  text: string,
  maxWidth: number,
  size: number,
  weight: PdfFontWeight,
  firstIndent = 0,
): string[] {
  const lines: string[] = [];
  let indent = firstIndent;

  for (const paragraph of text.split("\n")) {
    let line = "";
    const push = () => {
      lines.push(line);
      line = "";
      indent = 0;
    };
    // Half a point of slack absorbs rounding between fontkit and react-pdf's layout.
    const fits = (candidate: string) =>
      measureText(candidate, size, weight) + indent <= maxWidth - 0.5;

    for (const word of paragraph.split(/[ \t]+/).filter(Boolean)) {
      const spaced = line === "" ? word : `${line} ${word}`;
      if (fits(spaced)) {
        line = spaced;
        continue;
      }
      if (line !== "") push();
      if (fits(word)) {
        line = word;
        continue;
      }
      // A word that only misses because of the indent starts the next line whole.
      if (indent > 0) {
        push();
        if (fits(word)) {
          line = word;
          continue;
        }
      }
      for (const piece of breakPieces(word)) {
        if (fits(line + piece)) {
          line += piece;
          continue;
        }
        if (line !== "") push();
        if (fits(piece)) {
          line = piece;
          continue;
        }
        const chunks = breakByChar(
          piece,
          maxWidth - indent - 0.5,
          size,
          weight,
        );
        for (const chunk of chunks.slice(0, -1)) {
          lines.push(chunk);
          indent = 0;
        }
        line = chunks.at(-1) ?? "";
      }
    }
    lines.push(line);
    indent = 0;
  }

  return lines;
}

export type FlowSegment = { text: string; size: number; weight: PdfFontWeight };

/** Lays styled pieces left to right, wrapping a long one onto further lines, each placed at `x`. */
export function flowSegments<T extends FlowSegment>(
  segments: T[],
  width: number,
  gap: number,
): (T & { x: number })[][] {
  const lines: (T & { x: number })[][] = [[]];
  let x = 0;
  for (const segment of segments) {
    let wrapped = wrapText(
      segment.text.replace(/\n/g, " · "),
      width,
      segment.size,
      segment.weight,
      x,
    );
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
    x += gap;
  }
  return lines;
}
