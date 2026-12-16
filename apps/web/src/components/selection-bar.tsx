"use client";

import { XIcon } from "lucide-react";
import { useEffect, type ComponentProps, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type SelectionBarProps = {
  /** "3 selected", already translated. */
  countLabel: string;
  /** Names the toolbar for screen readers. */
  label: string;
  clearLabel: string;
  onClear: () => void;
  /** `SelectionBarButton`s, or menus triggered by one. */
  children: ReactNode;
};

/** The floating bar a list shows while rows are selected; render it last in the list's column so it docks at the bottom. */
export function SelectionBar({
  countLabel,
  label,
  clearLabel,
  onClear,
  children,
}: SelectionBarProps) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // A menu or dialog open over the list closes first on its own Escape.
      if (event.key !== "Escape" || event.defaultPrevented) return;
      onClear();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClear]);

  return (
    // The negative margin reaches into `PageContainer`'s bottom padding, so a short list still docks near the edge.
    <div className="pointer-events-none sticky bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 -mb-13 mt-auto flex justify-center pt-4">
      {/* `dark` flips the tokens, so the bar is a dark island on a light page and its buttons follow. */}
      <div
        role="toolbar"
        aria-label={label}
        className="dark pointer-events-auto flex max-w-full items-center gap-1.5 rounded-full bg-background py-1.5 ps-5 pe-1.5 text-foreground shadow-lg ring-1 ring-border"
      >
        <span className="me-2 text-sm whitespace-nowrap tabular-nums">
          {countLabel}
        </span>
        {children}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="shrink-0 rounded-full"
          aria-label={clearLabel}
          onClick={onClear}
        >
          <XIcon />
        </Button>
      </div>
    </div>
  );
}

const TONES = {
  primary: "bg-foreground text-background hover:bg-foreground/90",
  default: "",
  destructive: "",
} as const;

const VARIANTS = {
  primary: "default",
  default: "outline",
  destructive: "destructive-solid",
} as const;

export function SelectionBarButton({
  tone = "default",
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, "variant"> & {
  tone?: keyof typeof TONES;
}) {
  return (
    <Button
      type="button"
      variant={VARIANTS[tone]}
      className={cn("shrink-0 rounded-full", TONES[tone], className)}
      {...props}
    />
  );
}
