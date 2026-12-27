"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  progressSegments,
  type Progress,
  type ProgressStatus,
} from "../lib/progress";

const BAR_COLOR: Record<ProgressStatus, string> = {
  passed: "bg-success",
  deviations: "bg-destructive",
  remaining: "bg-muted",
};
const RING_COLOR: Record<ProgressStatus, string> = {
  passed: "stroke-success",
  deviations: "stroke-destructive",
  remaining: "stroke-muted",
};

export const TODAY_HEADER_PROGRESS_CLASS =
  "@max-[60rem]/today-header:order-last @max-[60rem]/today-header:col-span-2 @max-[60rem]/today-header:justify-self-start";

function useProgressSummary({ done, total }: Progress): string {
  const t = useTranslations("TodayPage.progress");
  return t("short", { completed: done, total });
}

function ProgressBreakdown({
  progress,
  className,
}: {
  progress: Progress;
  className: string;
}) {
  const t = useTranslations("TodayPage.progress");
  const summary = useProgressSummary(progress);

  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute left-0 z-50 grid min-w-44 gap-2 rounded-md border border-border/50 bg-background px-3 py-2.5 text-left text-sm leading-none font-normal whitespace-nowrap text-foreground shadow-xl",
        className,
      )}
    >
      <div className="leading-5 font-medium">{summary}</div>
      {progressSegments(progress).map(({ status, count }) => (
        <div key={status} className="flex items-center gap-2">
          <span
            className={cn("size-3 shrink-0 rounded-xs", BAR_COLOR[status])}
          />
          <span className="flex-1 text-muted-foreground">{t(status)}</span>
          <span className="font-mono font-medium tabular-nums">{count}</span>
        </div>
      ))}
    </div>
  );
}

function ProgressRing({ progress }: { progress: Progress }) {
  return (
    <svg viewBox="0 0 28 28" aria-hidden className="size-7 shrink-0 -rotate-90">
      {progressSegments(progress).map(({ status, start, percent }) =>
        percent > 0 ? (
          <circle
            key={status}
            cx="14"
            cy="14"
            r="11"
            fill="none"
            strokeWidth="6"
            pathLength="100"
            strokeDasharray={`${percent} 100`}
            strokeDashoffset={-start}
            className={RING_COLOR[status]}
          />
        ) : null,
      )}
    </svg>
  );
}

/** A tap opens the breakdown; a tap anywhere else or Escape closes it. */
export function ProgressRingButton({ progress }: { progress: Progress }) {
  const summary = useProgressSummary(progress);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: PointerEvent) {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  if (progress.total === 0) return null;

  return (
    <Button
      ref={ref}
      variant="ghost"
      size="icon"
      className="relative"
      aria-label={summary}
      aria-expanded={open}
      onClick={() => setOpen((current) => !current)}
      data-testid="today-progress-ring"
    >
      <ProgressRing progress={progress} />
      {open ? (
        <ProgressBreakdown progress={progress} className="top-10" />
      ) : null}
    </Button>
  );
}

/** The bar and its count are one hover target for the breakdown. */
export function ProgressSummary({ progress }: { progress: Progress }) {
  const summary = useProgressSummary(progress);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  // An empty element still holds the header's middle column.
  if (progress.total === 0) {
    return <div className="@max-[60rem]/today-header:hidden" />;
  }

  return (
    <div
      role="progressbar"
      aria-label={summary}
      aria-valuemin={0}
      aria-valuemax={progress.total}
      aria-valuenow={progress.done}
      // Focus opens it too, which is how a tap on a tablet shows it.
      tabIndex={0}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      className={cn(
        "flex cursor-default items-center gap-2.5 rounded-md px-1.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 @max-[60rem]/today-header:-ml-1.5",
        TODAY_HEADER_PROGRESS_CLASS,
      )}
    >
      {/* Taller than the bar, so it is easier to hit. */}
      <div aria-hidden className="relative flex h-6 w-32 shrink-0 items-center">
        <div className="flex h-2 w-full overflow-hidden rounded-full">
          {progressSegments(progress).map(({ status, percent }) => (
            <div
              key={status}
              className={BAR_COLOR[status]}
              style={{ width: `${percent}%` }}
            />
          ))}
        </div>
        {hovered || focused ? (
          <ProgressBreakdown progress={progress} className="top-7" />
        ) : null}
      </div>
      <span
        aria-hidden
        className="text-sm font-semibold whitespace-nowrap tabular-nums"
      >
        {summary}
      </span>
    </div>
  );
}
