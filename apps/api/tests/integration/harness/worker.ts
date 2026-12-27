import { availableParallelism } from "node:os";

export const INTEGRATION_WORKERS = Math.min(8, availableParallelism());

export function workerDatabaseUrl(baseUrl: string, worker: number): string {
  const url = new URL(baseUrl);
  url.pathname = url.pathname.replace(/_test$/, `_w${worker}_test`);
  return url.toString();
}

/** Counts down from the configured index; index 0 belongs to a local app. */
export function workerRedisUrl(baseUrl: string, worker: number): string {
  const url = new URL(baseUrl);
  const index = Number(url.pathname.slice(1) || "0") - (worker - 1);

  if (!Number.isInteger(index) || index < 1) {
    throw new Error(
      `Refusing Redis index ${index} for worker ${worker}: raise the index in TEST_REDIS_URL.`,
    );
  }

  url.pathname = `/${index}`;
  return url.toString();
}
