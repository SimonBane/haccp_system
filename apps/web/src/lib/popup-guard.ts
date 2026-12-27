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
