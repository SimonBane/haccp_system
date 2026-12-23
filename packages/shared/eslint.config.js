import config from "@haccp/eslint-config/base";
import { timeZoneRestrictions } from "@haccp/eslint-config/restrictions";

export default [
  ...config,
  { rules: { "no-restricted-syntax": ["error", ...timeZoneRestrictions] } },
];
