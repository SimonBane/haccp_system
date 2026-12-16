"use client";

import type { CheckCategory } from "@haccp/shared";
import { ChevronRightIcon, PencilIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CHECK_CATEGORY_ICONS } from "../../lib/category-icon";

type Props = {
  name: string;
  category: CheckCategory | "";
  selected: boolean;
  /** Issues are being shown and the name or category is missing. */
  hasIssues: boolean;
  /** Phone layout: smaller type and a chevron into the sheet. */
  compact: boolean;
  onSelect: () => void;
  /** The rows under the name: what the check covers and when it is done. */
  children?: ReactNode;
};

const TODO_BADGE = "border-dashed border-foreground/25 text-muted-foreground";

/** First card on the canvas: the check's name and category, then the rows that place it in the day. */
export function CheckDetailsCard({
  name,
  category,
  selected,
  hasIssues,
  compact,
  onSelect,
  children,
}: Props) {
  const t = useTranslations("ChecksPage.builder");
  const tChecks = useTranslations("Checks");
  const CategoryIcon = category ? CHECK_CATEGORY_ICONS[category] : null;
  const todo = cn(
    TODO_BADGE,
    hasIssues && "border-destructive text-destructive",
  );

  return (
    <div
      className="flex flex-col rounded-xl bg-card shadow-xs ring-1 ring-foreground/10"
      data-testid="check-builder-details-card"
    >
      <div
        className={cn(
          "relative flex items-center gap-4 rounded-t-xl transition-colors last:rounded-b-xl hover:bg-muted/50",
          compact ? "py-3.5 pr-3 pl-4" : "px-6 py-5",
          selected && "bg-primary/[0.04] ring-2 ring-primary ring-inset",
        )}
      >
        <Button
          type="button"
          variant="ghost"
          className="absolute inset-0 z-[1] h-auto rounded-[inherit] p-0 hover:bg-transparent"
          aria-label={t("editCheckDetails")}
          aria-pressed={compact ? undefined : selected}
          onClick={onSelect}
        />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <h2
            className={cn(
              "truncate font-medium",
              compact ? "text-base" : "text-lg",
              !name.trim() &&
                (hasIssues ? "text-destructive" : "text-muted-foreground"),
            )}
          >
            {name.trim() || t("untitledCheck")}
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {category && CategoryIcon ? (
              <Badge variant="outline">
                <CategoryIcon aria-hidden />
                {tChecks(`categories.${category}`)}
              </Badge>
            ) : (
              <Badge variant="outline" className={todo}>
                {t("categoryMissing")}
              </Badge>
            )}
          </div>
        </div>
        {compact ? (
          <ChevronRightIcon
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden
          />
        ) : (
          <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
            <PencilIcon className="size-3.5" aria-hidden />
            {t("checkDetails")}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}
