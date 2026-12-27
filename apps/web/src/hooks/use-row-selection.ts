"use client";

import { useRef, useState } from "react";
import { toggleRowSelection } from "@/lib/row-selection";

/** Selection for a checkbox list, with shift-click ranges; pair it with `SelectionBar`. */
export function useRowSelection() {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const anchor = useRef<string | null>(null);

  const toggle = (
    id: string,
    orderedIds: readonly string[],
    extend: boolean,
  ) => {
    setSelected((current) =>
      toggleRowSelection(current, orderedIds, id, {
        anchor: anchor.current,
        extend,
      }),
    );
    anchor.current = id;
  };

  const replace = (ids: Iterable<string>) => {
    const next = new Set(ids);
    anchor.current = next.size === 1 ? [...next][0] : null;
    setSelected(next);
  };

  const clear = () => {
    anchor.current = null;
    setSelected(new Set());
  };

  return { selected, toggle, replace, clear };
}
