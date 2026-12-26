import * as Sentry from "@sentry/hono/node";
import { waitUntil } from "@vercel/functions";
import { withoutQueryValues } from "../lib/db-errors.js";
import { logger } from "../lib/logger.js";
import { isSentryEnabled } from "../lib/sentry.js";

const SENTRY_FLUSH_MS = 2000;

const running = new Set<Promise<void>>();

/** To Sentry only. The task must await flushReports before it ends. */
export function reportTaskError(
  name: string,
  err: unknown,
  extra?: Record<string, string>,
): void {
  if (!isSentryEnabled()) return;
  Sentry.captureException(withoutQueryValues(err), {
    tags: { background_task: name },
    extra,
  });
}

/** Vercel may freeze the instance once waitUntil settles, with a report still unsent. */
export async function flushReports(): Promise<void> {
  if (isSentryEnabled()) await Sentry.flush(SENTRY_FLUSH_MS);
}

/** Logs and reports a failed task. Resolves once the report is out. */
export async function reportTaskFailure(
  name: string,
  err: unknown,
): Promise<void> {
  logger.error({ err, task: name }, "Background task failed");
  reportTaskError(name, err);
  await flushReports();
}

async function run(name: string, task: () => Promise<void>): Promise<void> {
  try {
    await task();
  } catch (err) {
    await reportTaskFailure(name, err);
  }
}

/** Starts work that the response doesn't wait for. A failure is reported, never thrown. */
export function runInBackground(name: string, task: () => Promise<void>): void {
  const tracked: Promise<void> = run(name, task).finally(() =>
    running.delete(tracked),
  );
  running.add(tracked);
  // Does nothing outside Vercel, where the process stays up on its own.
  waitUntil(tracked);
}

/** Resolves once everything started so far has finished. For scripts and tests. */
export async function settleBackground(): Promise<void> {
  // A loop, because a task may start another one.
  while (running.size > 0) await Promise.all(running);
}
