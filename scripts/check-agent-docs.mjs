#!/usr/bin/env node
/**
 * Keeps prose honest: the always-loaded instructions stay inside a byte budget, and
 * every repo path or pnpm script a tracked Markdown file names still exists.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";

/** Loaded into every agent session. Over budget? Enforce the rule in code instead of adding it here. */
const ALWAYS_LOADED_BUDGET = 2048;
const ALWAYS_LOADED = /(^|\/)(CLAUDE|AGENTS|GEMINI)\.md$/;

/** @param {...string} patterns */
const tracked = (...patterns) =>
  execFileSync("git", ["ls-files", ...patterns], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean);

/** @param {string} file */
const scriptsOf = (file) =>
  JSON.parse(readFileSync(file, "utf8")).scripts ?? {};

const rootScripts = scriptsOf("package.json");
const packageScripts = Object.fromEntries(
  tracked("package.json", "*/package.json")
    .filter((file) => file !== "package.json")
    .map((file) => [
      JSON.parse(readFileSync(file, "utf8")).name,
      scriptsOf(file),
    ]),
);
const topLevel = new Set(tracked().map((file) => file.split("/")[0]));

/** Env files and build output are real but never in a fresh checkout. @param {string} file */
const isIgnored = (file) =>
  spawnSync("git", ["check-ignore", "-q", file]).status === 0;

/** @type {string[]} */
const problems = [];

// Dated specs describe the repo as it was, so their paths may be gone.
const docs = tracked("*.md").filter(
  (file) => !file.startsWith("docs/") && existsSync(file),
);

const loaded = docs.filter((file) => ALWAYS_LOADED.test(file));
const bytes = loaded.reduce(
  (sum, file) => sum + readFileSync(file).byteLength,
  0,
);
if (bytes > ALWAYS_LOADED_BUDGET) {
  problems.push(
    `${loaded.join(" + ")} is ${bytes} bytes, over ${ALWAYS_LOADED_BUDGET}: turn a rule into a lint or test and delete its prose`,
  );
}

for (const file of docs) {
  const text = readFileSync(file, "utf8");

  for (const [, code] of text.matchAll(/`([^`\n]+)`/g)) {
    const isPath =
      /^[\w.@[\]()-]+(\/[\w.@[\]()-]+)+\/?$/.test(code) &&
      topLevel.has(code.split("/")[0]);
    if (
      isPath &&
      !existsSync(code) &&
      !existsSync(path.join(path.dirname(file), code)) &&
      !isIgnored(code)
    ) {
      problems.push(`${file}: no such path ${code}`);
    }
  }

  for (const [, name, script] of text.matchAll(
    /pnpm (?:--filter (@haccp\/[\w-]+) )?((?:db|docker|test|docs|format):[\w:-]+)/g,
  )) {
    if (!(script in (name ? (packageScripts[name] ?? {}) : rootScripts))) {
      problems.push(`${file}: no script "${script}" in ${name ?? "the root"}`);
    }
  }
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(
  `Agent docs OK: ${docs.length} files, ${bytes} always-loaded bytes`,
);
