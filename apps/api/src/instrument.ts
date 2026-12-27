import * as Sentry from "@sentry/hono/node";
import { isSentryEnabled } from "./lib/sentry.js";

if (isSentryEnabled()) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: "production",
    // Left unset, v11 sends bodies, cookies, user info and SQL; this is v10's restrictive default.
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
    integrations: [Sentry.pinoIntegration()],
    tracesSampler: ({ name, inheritOrSampleWith }) => {
      if (name.includes("/health")) {
        return 0;
      }

      return inheritOrSampleWith(0.1);
    },
    // A failed query's span carries Postgres' message, which can quote a value.
    beforeSendSpan: (span) => {
      delete span.attributes?.["sentry.status.message"];
      return span;
    },
    beforeSendLog: (log) => {
      if (log.level === "debug" || log.level === "trace") {
        return null;
      }

      return log;
    },
  });
}
