/** Keeps a flag on until `work` settles. React Compiler skips components that contain `finally`, so it lives here. */
export async function whilePending<T>(
  setPending: (pending: boolean) => void,
  work: () => Promise<T>,
): Promise<T> {
  setPending(true);
  try {
    return await work();
  } finally {
    setPending(false);
  }
}
