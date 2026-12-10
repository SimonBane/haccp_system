import { describe, expect, it } from "vitest";
import type { PdfFontWeight } from "./fonts";
import {
  MEASURE_CACHE_LIMIT,
  breakPieces,
  measureCacheSize,
  measureText,
  wrapText,
} from "./measure";

describe("measureText", () => {
  it("is wider in bold than regular", () => {
    expect(measureText("Температура", 8.5, 700)).toBeGreaterThan(
      measureText("Температура", 8.5, 400),
    );
  });

  it("scales with size", () => {
    expect(measureText("Камера", 17, 400)).toBeCloseTo(
      2 * measureText("Камера", 8.5, 400),
      5,
    );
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
    const lines = wrapText(
      "Почистване и дезинфекция на работни повърхности",
      80,
      8.5,
      400,
    );
    expect(lines.length).toBeGreaterThan(1);
    expect(
      lines.every((line) => !line.startsWith(" ") && !line.endsWith(" ")),
    ).toBe(true);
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

  it("moves a word that does not fit after the indent to the next line", () => {
    expect(wrapText("Изпълнена днес", 100, 8.5, 400, 90)).toEqual([
      "",
      "Изпълнена днес",
    ]);
  });

  it("returns one empty line for empty text", () => {
    expect(wrapText("", 100, 8.5, 400)).toEqual([""]);
  });

  // Measures past the whole cache limit: CI runners need longer than Vitest's 5s default.
  it("keeps its cache bounded on a long-lived server", () => {
    for (let index = 0; index <= MEASURE_CACHE_LIMIT + 50; index += 1)
      measureText(`L${index}`, 8.5, 400);
    expect(measureCacheSize()).toBeLessThanOrEqual(MEASURE_CACHE_LIMIT);
  }, 30_000);
});
