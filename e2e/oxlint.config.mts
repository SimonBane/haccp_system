import config from "@haccp/oxlint-config/node";

export default {
  ...config,
  ignorePatterns: [
    ...config.ignorePatterns,
    "playwright-report/**",
    "test-results/**",
    ".auth/**",
  ],
};
