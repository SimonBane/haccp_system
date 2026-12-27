/** Clerk's getToken waits for its script, without end if a network blocks it. */
export const SESSION_TOKEN_TIMEOUT_MS = 15_000;

export async function sessionToken(
  getToken: () => Promise<string | null>,
): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error("Clerk did not load in time")),
      SESSION_TOKEN_TIMEOUT_MS,
    );
  });

  try {
    return await Promise.race([getToken(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
