import config from "@haccp/oxlint-config/base";
import { timeZoneRestrictions } from "@haccp/oxlint-config/restrictions";

export default {
  ...config,
  rules: {
    ...config.rules,
    "eslint-js/no-restricted-syntax": ["error", ...timeZoneRestrictions],
  },
};
