export const GRID_SEARCH_DEBOUNCE_MS = 350;

export type SearchCommitter = {
  push: (value: string) => void;
  flush: () => void;
};

/**
 * Typing is debounced; clearing commits at once so the full list comes back
 * immediately. `flush` commits what is still waiting.
 */
export function createSearchCommitter(options: {
  onCommit: (value: string) => void;
  delayMs?: number;
}): SearchCommitter {
  const delayMs = options.delayMs ?? GRID_SEARCH_DEBOUNCE_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending = "";

  const cancel = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };

  const flush = () => {
    if (timer === undefined) return;
    cancel();
    options.onCommit(pending);
  };

  return {
    push(value: string) {
      cancel();

      if (value.trim() === "") {
        options.onCommit("");
        return;
      }

      pending = value;
      timer = setTimeout(flush, delayMs);
    },
    flush,
  };
}
