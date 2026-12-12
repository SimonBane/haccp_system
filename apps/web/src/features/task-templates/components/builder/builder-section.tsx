"use client";

import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A titled part of a section card (days, times, opens, overdue), so each reads as its own step. */
export function SubPanel({
  icon: Icon,
  title,
  titleId,
  description,
  aside,
  compact = false,
  children,
}: {
  icon: LucideIcon;
  title: string;
  titleId?: string;
  description: string;
  aside?: ReactNode;
  compact?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-xl border bg-card",
        compact ? "p-3" : "p-4",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span
            aria-hidden
            className="flex size-7 shrink-0 items-center justify-center rounded-lg border bg-card text-primary"
          >
            <Icon className="size-4" />
          </span>
          <div className="flex min-w-0 flex-col">
            <span id={titleId} className="text-sm font-semibold">
              {title}
            </span>
            <span className="text-xs text-muted-foreground">{description}</span>
          </div>
        </div>
        {aside}
      </div>
      {children}
    </div>
  );
}
