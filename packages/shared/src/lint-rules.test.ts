import { fileURLToPath } from "node:url";
import { lintExamples } from "@haccp/oxlint-config/examples";
import { expect, it } from "vitest";

/** One example per rule of ours: a path, its source, and the message it must get, or null for none. */
const EXAMPLES: [path: string, source: string, message: string | null][] = [
  [
    "src/a3.ts",
    `export const t = Temporal.Now.instant().toLocaleString("bg");`,
    "Formats in the machine's time zone",
  ],
  [
    "src/a.ts",
    "export const y = Temporal.Now.plainDateISO();",
    "Reads the machine's time zone",
  ],
  ["src/a2.ts", "export const y = new Date();", "Use Temporal"],
  [
    "src/a.test.ts",
    "export type T = { at: Date | null };",
    "Do not use `Date` as a type",
  ],
];

const findings = lintExamples(
  fileURLToPath(new URL("..", import.meta.url)),
  EXAMPLES,
);

it.each(EXAMPLES)("%s: %s", (path, _source, message) => {
  const own = findings.filter((finding) => finding.startsWith(`${path}: `));
  expect(own).toEqual(message ? [expect.stringContaining(message)] : []);
});
