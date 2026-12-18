"use client";

import { getStarterChecks, type StarterCheck } from "@haccp/shared";
import { ChevronRightIcon, PlusIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { CHECK_CATEGORY_ICONS } from "../../lib/category-icon";

type Props = {
  onPick: (source: StarterCheck | null) => void;
};

const CARD_CLASS =
  "h-auto w-full rounded-xl bg-card text-left font-normal whitespace-normal shadow-xs ring-1 ring-foreground/10 transition-shadow hover:bg-card hover:shadow-md hover:ring-foreground/20 [&>span]:w-full";

/** Starter forms are copied into the organisation, in the admin's language, and are theirs to change. */
export function TemplateStep({ onPick }: Props) {
  const t = useTranslations("ChecksPage.create");
  const locale = useLocale();
  const starters = useMemo(() => getStarterChecks(locale), [locale]);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8">
      <div className="flex flex-col gap-1.5">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("startTitle")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("startDescription")}</p>
      </div>

      <Button
        type="button"
        variant="ghost"
        className={cn(
          CARD_CLASS,
          "justify-start border-dashed border-foreground/25 bg-transparent p-4 shadow-none ring-0 [&>span]:gap-4",
        )}
        onClick={() => onPick(null)}
        data-testid="form-template-blank"
      >
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <PlusIcon className="size-5" aria-hidden />
        </span>
        <span className="flex flex-1 flex-col">
          <span className="font-medium">{t("blank")}</span>
          <span className="text-sm text-muted-foreground">
            {t("blankDescription")}
          </span>
        </span>
        <ChevronRightIcon
          className="size-4 text-muted-foreground"
          aria-hidden
        />
      </Button>

      <section className="flex flex-col gap-4" aria-labelledby="starters-title">
        <h2 id="starters-title" className="text-lg font-medium">
          {t("starters")}
        </h2>

        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {starters.map((starter) => {
            const Icon = CHECK_CATEGORY_ICONS[starter.category];
            return (
              <li key={starter.key} className="flex">
                <Button
                  type="button"
                  variant="ghost"
                  className={cn(
                    CARD_CLASS,
                    "items-stretch p-5 [&>span]:h-full [&>span]:flex-col [&>span]:items-stretch [&>span]:gap-3.5",
                  )}
                  onClick={() => onPick(starter)}
                  data-testid="form-template"
                >
                  <span className="grid size-9 place-items-center rounded-lg bg-muted">
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <span className="flex flex-col gap-1">
                    <span className="font-medium">{starter.name}</span>
                    <span className="text-sm text-muted-foreground">
                      {starter.description}
                    </span>
                  </span>
                  <Separator className="mt-auto" />
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {t("fieldCount", {
                      count: starter.definition.fields.length,
                    })}
                  </span>
                </Button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
