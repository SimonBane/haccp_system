import { networkRequestError } from "./api-utils";

/** Gives up after the limit and aborts, so a request never hangs unseen. */
export async function withTimeLimit<T>(
  milliseconds: number,
  reason: string,
  send: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  // Not AbortSignal.timeout: the wait for the session token doesn't listen to a signal.
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(networkRequestError(new Error(reason)));
      controller.abort();
    }, milliseconds);
  });

  try {
    return await Promise.race([send(controller.signal), limit]);
  } finally {
    clearTimeout(timer);
  }
}
