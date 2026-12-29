import { withTimeLimit } from "./time-limit";

/** Longer than a save's: a slow first load should still succeed. */
export const READ_TIME_LIMIT_MS = 30_000;

/** A read that never ends would hold back every later reload, so it gives up. */
export function withReadLimit<T>(
  send: (signal: AbortSignal) => Promise<T>,
  cancelled?: AbortSignal,
): Promise<T> {
  return withTimeLimit(
    READ_TIME_LIMIT_MS,
    "The read took too long",
    send,
    cancelled,
  );
}
