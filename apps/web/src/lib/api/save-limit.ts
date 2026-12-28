import { networkRequestError } from "./api-utils";

export const SAVE_TIME_LIMIT_MS = 15_000;

/** Fails at once offline and gives up after the limit, so a save never hangs unseen. */
export async function withSaveLimit<T>(
  send: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  if (navigator.onLine === false) {
    throw networkRequestError(new Error("The device is offline"));
  }

  // Not AbortSignal.timeout: the wait for the session token doesn't listen to a signal.
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(networkRequestError(new Error("The save took too long")));
      controller.abort();
    }, SAVE_TIME_LIMIT_MS);
  });

  try {
    return await Promise.race([send(controller.signal), limit]);
  } finally {
    clearTimeout(timer);
  }
}
