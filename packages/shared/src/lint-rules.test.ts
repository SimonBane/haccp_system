import { fileURLToPath } from "node:url";
import { lintExamples } from "@haccp/oxlint-config/examples";
import { expect, it } from "vitest";

/** One example per rule of ours: a path, its source, and the message it must get, or null for none. */
const EXAMPLES: [path: string, source: string, message: string | null][] = [
  [
    "src/a.ts",
    "export const y = new Date().getMonth();",
    "Reads the machine's time zone",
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
