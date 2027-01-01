// First, before any screen runs: Safari below 27.3 has no Temporal.
import "temporal-polyfill/global";
import {
  browserTracingIntegration,
  captureRouterTransitionStart,
  consoleLoggingIntegration,
  init,
} from "@sentry/nextjs";
import { getTracePropagationTargets } from "@/lib/sentry";
import { initSentry } from "./sentry.shared.config";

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
