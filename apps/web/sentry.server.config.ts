import * as Sentry from "@sentry/nextjs";
import { initSentry } from "./sentry.shared.config";

initSentry(Sentry.init, process.env.SENTRY_DSN, {
  includeLocalVariables: true,
  integrations: [
    Sentry.consoleLoggingIntegration({
      levels: ["warn", "error"],
    }),
  ],
});
