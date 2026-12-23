import path from "node:path";

export const PDF_FONT_WEIGHTS = [400, 600, 700] as const;

export type PdfFontWeight = (typeof PDF_FONT_WEIGHTS)[number];

export type PdfFontScript = "latin" | "cyrillic" | "math";

// Fontsource ships per-script subsets; react-pdf falls back along the family list per glyph.
export const PDF_FONT_SCRIPTS: readonly PdfFontScript[] = [
  "latin",
  "cyrillic",
  "math",
];

export const PDF_FONT_FAMILY = ["NotoSans", "NotoSansCyrillic", "NotoSansMath"];

const FONTS = "node_modules/@fontsource";

export function pdfFontFile(
  script: PdfFontScript,
  weight: PdfFontWeight,
): string {
  const [pkg, file] =
    script === "math"
      ? ["noto-sans-math", "noto-sans-math-latin-400-normal.woff"]
      : ["noto-sans", `noto-sans-${script}-${weight}-normal.woff`];
  return path.join(process.cwd(), FONTS, pkg, "files", file);
}
