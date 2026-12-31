import { useState } from "react";
import { useOnLeave, useOnReturn } from "@/hooks/use-screen-visits";

type OpenChange<Details> = (open: boolean, details: Details) => void;

/** Coming back to a screen that was left closes it too, and then there are no `details`. */
export type ClosesOnLeave<
  Props extends { onOpenChange?: OpenChange<never> | undefined },
> = Omit<Props, "onOpenChange"> & {
  onOpenChange?:
    | ((
        open: boolean,
        details?: Parameters<NonNullable<Props["onOpenChange"]>>[1],
      ) => void)
    | undefined;
};

/** Portals stay on the page when their screen is hidden, and would open again on the way back. */
export function useCloseOnLeave<Details extends { isCanceled: boolean }>({
  open: ownerOpen,
  defaultOpen = false,
  onOpenChange,
}: {
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean, details?: Details) => void) | undefined;
}): { open: boolean; onOpenChange: OpenChange<Details> } {
  const [ownOpen, setOwnOpen] = useState(defaultOpen);
  // An owner may keep it open, which must not show it over the next screen.
  const [isAway, setIsAway] = useState(false);
  const open = ownerOpen ?? ownOpen;

  const change = (next: boolean, details?: Details) => {
    onOpenChange?.(next, details);
    if (!details?.isCanceled) setOwnOpen(next);
  };

  useOnLeave(() => {
    if (open) setIsAway(true);
  });
  // Not on leaving: unmounting looks the same, and another layout may be taking over the open pop-up.
  useOnReturn(() => {
    setIsAway(false);
    if (isAway && open) change(false);
  });

  return { open: open && !isAway, onOpenChange: change };
}
