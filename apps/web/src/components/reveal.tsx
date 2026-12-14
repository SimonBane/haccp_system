"use client";

import type { ReactNode } from "react";
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible";

type Props = {
  open: boolean;
  /** Classes for the content; put spacing from the content above here as top padding, so it animates too. */
  className?: string;
  children: ReactNode;
};

/** Slides content down when it opens and up when it closes; renders nothing while closed. */
export function Reveal({ open, className, children }: Props) {
  return (
    // empty:hidden: a closed root is an empty flex item, which would still take its parent's gap.
    <Collapsible open={open} className="empty:hidden">
      {/* clip + margin rather than hidden, so the focus rings of inputs at the edges stay visible. */}
      <CollapsibleContent className="h-(--collapsible-panel-height) overflow-clip transition-[height] duration-150 ease-out [overflow-clip-margin:4px] data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none">
        <div className={className}>{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}
