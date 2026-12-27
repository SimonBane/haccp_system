import { defaultExclude, defineConfig, mergeConfig } from "vitest/config";
import { sourceConditions, temporalEquality } from "./source.js";

/**
 * Unit suites run against source only.
 *
 * Vitest collects `dist` copies — `defaultExclude` is only node_modules and .git.
 * Anchor `include` to `src/`; the build-output excludes survive someone widening it.
 */
export const UNIT_INCLUDE = ["src/**/*.test.ts", "src/**/*.test.tsx"];

export const UNIT_EXCLUDE = [
  ...defaultExclude,
  "**/dist/**",
  "**/.next/**",
  "**/.turbo/**",
  "**/build/**",
  "**/coverage/**",
  "**/tests/**",
  "**/e2e/**",
  "**/*.integration.test.ts",
];

/**
 * @param {import("vitest/config").ViteUserConfig} [overrides]
 * @returns {import("vitest/config").ViteUserConfig}
 */
export function defineUnitConfig(overrides = {}) {
  return mergeConfig(
    defineConfig({
      ...sourceConditions,
      test: {
        include: UNIT_INCLUDE,
        setupFiles: [temporalEquality],
        exclude: UNIT_EXCLUDE,
        passWithNoTests: false,
        // Collected only under `--coverage`; `include` lists untested files too, not just imported ones.
        coverage: {
          provider: "v8",
          include: ["src/**/*.{ts,tsx}"],
          exclude: ["src/**/*.test.{ts,tsx}", "src/**/*.d.ts"],
          reporter: ["text-summary", "html"],
        },
      },
    }),
    defineConfig(overrides),
  );
}
