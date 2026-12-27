import { fileURLToPath } from "node:url";
import { lintExamples } from "@haccp/oxlint-config/examples";
import { expect, it } from "vitest";

/** One example per rule of ours: a path, its source, and the message it must get, or null for none. */
const EXAMPLES: [path: string, source: string, message: string | null][] = [
  [
    "src/features/a/a.tsx",
    "export const A = () => <button />;",
    "Compose from",
  ],
  [
    "src/features/a/a2.tsx",
    "export const A = () => <p>Hello</p>;",
    "Add the text",
  ],
  [
    "src/features/a/a3.tsx",
    "export const A = () => <p>Здравей</p>;",
    "Add the text",
  ],
  [
    "src/features/a/a4.tsx",
    `export const A = () => <p title="Hello" />;`,
    "Add the text",
  ],
  [
    "src/features/a/a.ts",
    `export const q = { queryKey: ["a"] };`,
    "Add the key to",
  ],
  [
    "src/features/a/a5.tsx",
    "declare const MyDialog: () => null; export const A = ({ open }: { open: boolean }) => open && <MyDialog />;",
    "Keep it mounted",
  ],
  [
    "src/features/a/a6.tsx",
    `export const A = () => <p className="rounded-2xl" />;`,
    "Use the shared steps",
  ],
  [
    "src/features/a/a7.tsx",
    "export const A = () => <p className={`x rounded-t-3xl`} />;",
    "Use the shared steps",
  ],
  [
    "src/features/a/a2.ts",
    `export const f = () => fetch("/x");`,
    "Use useAuthenticatedFetch",
  ],
  [
    "src/features/a/a3.ts",
    "export const y = Temporal.Now.plainDateISO();",
    "Reads the machine's time zone",
  ],
  ["src/features/a/a5.ts", "export const y = new Date();", "Use Temporal"],
  ["src/lib/api/a2.ts", "export const y = Date.now();", "Use Temporal"],
  [
    "src/features/a/a6.test.ts",
    "export type T = { at: Date | null };",
    "Do not use `Date` as a type",
  ],
  ["src/features/a/index.ts", "export const a = 1;", "No feature barrels"],
  [
    "src/components/ui/a.ts",
    `import { x } from "@/features/a/b"; export const y = x;`,
    "UI primitives hold",
  ],
  [
    "src/components/ui/a2.ts",
    `import { x } from "@/lib/api/a/b"; export const y = x;`,
    "UI primitives hold",
  ],
  [
    "src/app/[locale]/(d)/x/page.tsx",
    "export default function Page() { return null; }",
    "Call setRequestLocale",
  ],
  [
    "src/app/[locale]/(d)/x2/page.tsx",
    `declare function setRequestLocale(l: string): void; export default function Page() { setRequestLocale("bg"); return <button />; }`,
    "Compose from",
  ],
  [
    "instrumentation-client.ts",
    `import * as Sentry from "@sentry/nextjs"; export const a = Sentry;`,
    "Import by name",
  ],
  [
    "src/features/a/a4.ts",
    "export function c(cb: () => void) { cb(); } c(async () => { await Promise.resolve(); });",
    "Promise returned",
  ],
  [
    "src/features/a/a8.tsx",
    "export const A = () => <form onSubmit={async () => { await Promise.resolve(); }} />;",
    null,
  ],
  [
    "src/features/landing/a.tsx",
    `export const A = () => <p className="rounded-2xl" />;`,
    null,
  ],
  ["src/components/ui/a.tsx", "export const A = () => <button />;", null],
  ["src/lib/api/a.ts", `export const f = () => fetch("/x");`, null],
  [
    "src/features/a/a.test.tsx",
    "export const A = () => <button>Hello</button>;",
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
