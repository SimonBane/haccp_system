import { networkRequestError } from "./api-utils";

/** Gives up after the limit and aborts, so a request never hangs unseen. `cancelled` aborts it earlier. */
export async function withTimeLimit<T>(
  milliseconds: number,
  reason: string,
  send: (signal: AbortSignal) => Promise<T>,
  cancelled?: AbortSignal,
): Promise<T> {
  // Not AbortSignal.timeout: the wait for the session token doesn't listen to a signal.
  const controller = new AbortController();
  // Not AbortSignal.any: Safari only has it since 17.4.
  const abort = () => controller.abort();
  cancelled?.addEventListener("abort", abort);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(networkRequestError(new Error(reason)));
      abort();
    }, milliseconds);
  });

  try {
    return await Promise.race([send(controller.signal), limit]);
  } finally {
    clearTimeout(timer);
    cancelled?.removeEventListener("abort", abort);
  }
}
