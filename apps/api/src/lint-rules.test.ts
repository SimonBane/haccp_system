import { fileURLToPath } from "node:url";
import { lintExamples } from "@haccp/oxlint-config/examples";
import { expect, it } from "vitest";

/** One example per rule of ours: a path, its source, and the message it must get, or null for none. */
const EXAMPLES: [path: string, source: string, message: string | null][] = [
  [
    "src/lib/a.ts",
    "export const y = new Date().getFullYear();",
    "Reads the machine's time zone",
  ],
  [
    "src/lib/a2.ts",
    "export const y = (d: Date) => d.toLocaleDateString();",
    "Formats in the machine's time zone",
  ],
  [
    "src/lib/a3.ts",
    `export const f = new Intl.DateTimeFormat("en");`,
    "Pass timeZone",
  ],
  [
    "src/modules/x/x.ts",
    "export const h = new Date().getHours();",
    "Reads the machine's time zone",
  ],
  [
    "src/modules/x/x2.ts",
    `export const f = (c: { get(k: string): string }) => c.get("a");`,
    "Read request state through",
  ],
  [
    "src/modules/x/x3.ts",
    `export function g() { throw new Error("x"); }`,
    "Throw an AppError subclass",
  ],
  [
    "src/modules/x/x.service.ts",
    `import { sql } from "drizzle-orm"; export const a = sql;`,
    "SQL belongs",
  ],
  [
    "src/modules/x/x.mapper.ts",
    `import { sql } from "drizzle-orm"; export const a = sql;`,
    "SQL belongs",
  ],
  [
    "src/modules/x/x2.service.ts",
    `import { checks } from "../../core/db/schema/checks.js"; export const a = checks;`,
    "SQL belongs",
  ],
  [
    "src/modules/x/x3.service.ts",
    `import { Hono } from "hono"; export const a = Hono;`,
    "HTTP belongs",
  ],
  [
    "src/modules/x/x4.service.ts",
    `import { stream } from "hono/a/b"; export const a = stream;`,
    "HTTP belongs",
  ],
  [
    "src/modules/x/x.routes.ts",
    `import { r } from "./x.repository.js"; export const a = r;`,
    "Routes parse input",
  ],
  [
    "src/modules/x/x2.routes.ts",
    `import { db } from "../../core/db/client.js"; export const a = db;`,
    "Routes parse input",
  ],
  [
    "src/modules/x/x.repository.ts",
    `import { NotFoundError } from "../../core/errors/app-errors.js"; export const a = NotFoundError;`,
    "A repository returns rows",
  ],
  [
    "src/modules/x/x5.service.ts",
    `import type { SQL } from "drizzle-orm"; export type S = SQL;`,
    null,
  ],
  [
    "src/modules/x/x6.service.ts",
    `import { CHECK_STATES } from "../../core/db/schema/checks.js"; export const a = CHECK_STATES;`,
    null,
  ],
  [
    "src/modules/x/x.service.test.ts",
    `import { sql } from "drizzle-orm"; export const a = [sql, new Date().getFullYear()];`,
    null,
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
