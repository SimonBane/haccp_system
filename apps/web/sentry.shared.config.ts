import type * as Sentry from "@sentry/nextjs";
import { isSentryEnabled } from "@/lib/sentry";

export const sentryInitOptions: Sentry.NodeOptions = {
  environment: "production",
  // Left unset, v11 sends bodies, cookies and user info; this is v10's restrictive default.
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: {
      request: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
      response: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
    },
    httpBodies: [],
    urlQueryParams: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
    genAI: { inputs: false, outputs: false },
    databaseQueryData: false,
    queues: false,
    graphQL: { document: false, variables: false },
  },
  tracesSampleRate: 0.1,
  tracesSampler: ({ name, inheritOrSampleWith }) => {
    if (name.includes("/health")) {
      return 0;
    }

    return inheritOrSampleWith(0.1);
  },
  beforeSendLog: (log) => {
    if (log.level === "debug" || log.level === "trace") {
      return null;
    }

    return log;
  },
};

export function initSentry(
  SentrySdk: typeof Sentry,
  dsn: string | undefined,
  options?: Sentry.NodeOptions,
): void {
  if (!isSentryEnabled() || !dsn) {
    return;
  }

  SentrySdk.init({
    ...sentryInitOptions,
    dsn,
    ...options,
  });
}
