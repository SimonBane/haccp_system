import { defaultExclude, defineConfig, mergeConfig } from "vitest/config";
import { sourceConditions, temporalEquality } from "./source.js";

/**
 * Suites that use real Postgres and Redis.
 *
 * Workers run files in parallel, so a suite must give each one its own database and
 * Redis index: tests wipe both. `isolate` stays default — each file needs its own
 * clients to close in `afterAll`.
 */
export const INTEGRATION_INCLUDE = ["tests/**/*.integration.test.ts"];

/**
 * @param {import("vitest/config").ViteUserConfig} [overrides]
 * @returns {import("vitest/config").ViteUserConfig}
 */
export function defineIntegrationConfig(overrides = {}) {
  return mergeConfig(
    defineConfig({
      ...sourceConditions,
      test: {
        include: INTEGRATION_INCLUDE,
        setupFiles: [temporalEquality],
        exclude: [...defaultExclude, "**/dist/**"],
        pool: "forks",
        hookTimeout: 60_000,
        testTimeout: 20_000,
      },
    }),
    defineConfig(overrides),
  );
}
