export function shouldAskOnFirstOpen({
  installed,
  permission,
  enabled,
  answered,
}: {
  installed: boolean;
  /** Null where the device can't be asked. */
  permission: NotificationPermission | null;
  /** Undefined until the settings have loaded. */
  enabled: boolean | undefined;
  answered: boolean;
}): boolean {
  return installed && permission === "default" && enabled === true && !answered;
}

const answeredThisVisit = new Set<string>();

/** Whether this person has answered the question on this device. */
export function firstOpenAnswer(
  storage: Pick<Storage, "getItem" | "setItem">,
  userId: string,
): { answered: () => boolean; remember: () => void } {
  const key = `first-open-answered:${userId}`;

  return {
    answered: () => {
      if (answeredThisVisit.has(userId)) {
        return true;
      }
      try {
        return storage.getItem(key) !== null;
      } catch {
        return false;
      }
    },
    remember: () => {
      answeredThisVisit.add(userId);
      try {
        storage.setItem(key, "1");
      } catch {
        // Private mode or blocked storage: the answer lasts for this visit only.
      }
    },
  };
}

const OPEN_POPUP =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';
// Server-rendered pages show these while they load, and no query runs then.
const SKELETON = '[data-slot="skeleton"]';
const FIELD_TAGS = ["INPUT", "TEXTAREA", "SELECT"];

/** Whether asking now would get in the way of what is on screen or under way. */
export function isPageBusy({
  isFetching,
  root,
  focused,
}: {
  isFetching: boolean;
  root: {
    querySelectorAll: (
      selectors: string,
    ) => ArrayLike<{ getClientRects: () => { length: number } }>;
  };
  focused: { tagName: string; isContentEditable?: boolean } | null;
}): boolean {
  const isTyping =
    focused !== null &&
    (FIELD_TAGS.includes(focused.tagName) ||
      focused.isContentEditable === true);

  return (
    isFetching ||
    isTyping ||
    root.querySelectorAll(OPEN_POPUP).length > 0 ||
    Array.from(root.querySelectorAll(SKELETON)).some(
      (skeleton) => skeleton.getClientRects().length > 0,
    )
  );
}

/** A popup still arriving catches taps meant for the page: those answer nothing. */
export function createAnswerGuard(marginMs: number) {
  let acceptsFrom = Number.POSITIVE_INFINITY;

  return {
    /** The opening animation has finished. */
    arrived: () => {
      acceptsFrom = performance.now() + marginMs;
    },
    // Not the wall clock: one set back would stop every answer.
    accepts: () => performance.now() >= acceptsFrom,
  };
}

/** The second click of a double click presses outside the popup the first one opened. */
export function isStrayClose(
  reason: string | undefined,
  guard: { accepts: () => boolean },
): boolean {
  // Its close button and Escape are meant, however soon.
  return reason === "outside-press" && !guard.accepts();
}

/** Calls `run` once, after `isBusy` has stayed false for `delayMs`; returns how to give up. */
export function runWhenQuiet({
  isBusy,
  watch,
  run,
  delayMs,
}: {
  isBusy: () => boolean;
  /** Reports anything that may change `isBusy`; returns how to stop. */
  watch: (onChange: () => void) => () => void;
  run: () => void;
  delayMs: number;
}): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const unwatch = watch(check);
  const stop = () => {
    cancel();
    unwatch();
  };

  function check() {
    if (isBusy()) {
      cancel();
      return;
    }
    // A running timer is left alone: a page that keeps changing while quiet would never ask.
    timer ??= setTimeout(() => {
      timer = undefined;
      if (!isBusy()) {
        stop();
        run();
      }
    }, delayMs);
  }

  check();
  return stop;
}
