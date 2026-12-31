import { useEffectEvent, useLayoutEffect, useRef } from "react";

/** Next keeps a left screen hidden, with its state. Unmounting counts as leaving too. */
export function useOnLeave(run: () => void): void {
  const onLeave = useEffectEvent(run);

  useLayoutEffect(() => () => onLeave(), []);
}

/** Not on the first showing. Runs before the browser paints. */
export function useOnReturn(run: () => void): void {
  const onReturn = useEffectEvent(run);
  const hasLeft = useRef(false);

  useLayoutEffect(() => {
    if (hasLeft.current) onReturn();
    return () => {
      hasLeft.current = true;
    };
  }, []);
}

/** Every time, the first included. Runs before the browser paints. */
export function useOnShow(run: () => void): void {
  const onShow = useEffectEvent(run);

  useLayoutEffect(() => onShow(), []);
}
