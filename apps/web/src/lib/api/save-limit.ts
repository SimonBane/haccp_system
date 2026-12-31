import { networkRequestError } from "./api-utils";
import { withTimeLimit } from "./time-limit";

export const SAVE_TIME_LIMIT_MS = 15_000;

/** Fails at once offline and gives up after the limit, so a save never hangs unseen. */
export async function withSaveLimit<T>(
  send: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  if (navigator.onLine === false) {
    throw networkRequestError(new Error("The device is offline"));
  }

  return withTimeLimit(SAVE_TIME_LIMIT_MS, "The save took too long", send);
}
