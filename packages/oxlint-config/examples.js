import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const OWN_RULES = new Set([
  "eslint-js(no-restricted-syntax)",
  "eslint(no-restricted-imports)",
  "eslint(no-restricted-globals)",
  "typescript(no-restricted-types)",
  "typescript(no-misused-promises)",
]);

const TSCONFIG = {
  compilerOptions: {
    strict: true,
    jsx: "preserve",
    module: "esnext",
    moduleResolution: "bundler",
    skipLibCheck: true,
  },
  include: ["**/*"],
};

export function lintExamples(workspaceDir, examples) {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "lint-examples-")));
  try {
    const modules = path.join(workspaceDir, "node_modules");
    copyFileSync(
      path.join(workspaceDir, "oxlint.config.mts"),
      path.join(dir, "oxlint.config.mts"),
    );
    symlinkSync(modules, path.join(dir, "node_modules"));
    writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
    writeFileSync(path.join(dir, "tsconfig.json"), JSON.stringify(TSCONFIG));
    for (const [file, source] of examples) {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      writeFileSync(path.join(dir, file), source);
    }

    const { stdout, stderr } = spawnSync(
      path.join(modules, ".bin", "oxlint"),
      [
        "--type-aware",
        "--disable-nested-config",
        "-c",
        "oxlint.config.mts",
        "--format=json",
        ...examples.map(([file]) => file),
      ],
      { cwd: dir, encoding: "utf8" },
    );
    if (!stdout.startsWith("{")) {
      throw new Error(`Oxlint did not run: ${stdout}${stderr}`);
    }
    return JSON.parse(stdout)
      .diagnostics.filter(({ code }) => OWN_RULES.has(code))
      .map(
        ({ filename, message, help }) =>
          `${filename}: ${message} ${help ?? ""}`,
      );
  } finally {
    rmSync(dir, { recursive: true });
  }
}
