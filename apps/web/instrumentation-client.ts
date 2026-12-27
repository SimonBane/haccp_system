import { getTracePropagationTargets } from "@/lib/sentry";
import { initSentry } from "./sentry.shared.config";
import {
  browserTracingIntegration,
  captureRouterTransitionStart,
  consoleLoggingIntegration,
  init,
} from "@sentry/nextjs";

initSentry(init, process.env.NEXT_PUBLIC_SENTRY_DSN, {
  integrations: [
    browserTracingIntegration({
      shouldCreateSpanForRequest: (url) => !url.match(/\/health$/),
    }),
    consoleLoggingIntegration({
      levels: ["warn", "error"],
    }),
  ],
  tracePropagationTargets: getTracePropagationTargets(),
});

export const onRouterTransitionStart = captureRouterTransitionStart;
