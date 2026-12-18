"use client";

import { TARGET_NAME_MAX_LENGTH, type TargetResponse } from "@haccp/shared";
import { CheckIcon, PlusIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type KeyboardEvent } from "react";
import { Field, FieldDescription, FieldTitle } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Toggle } from "@/components/ui/toggle";
import {
  SUGGESTED_PARTS,
  addPart,
  partChoices,
  togglePart,
  type PartDraft,
} from "@/features/targets/lib/room-parts";
import { cn } from "@/lib/utils";

const CHIP_CLASS = "h-8 rounded-full font-normal max-md:h-9";

type RoomPartsFieldProps = {
  id: string;
  value: PartDraft[];
  onChange: (parts: PartDraft[]) => void;
  /** The room's parts as saved, to warn before one leaves its checks. */
  saved: readonly TargetResponse[];
};

export function RoomPartsField({
  id,
  value,
  onChange,
  saved,
}: RoomPartsFieldProps) {
  const t = useTranslations("TargetsPage.parts");
  const [draft, setDraft] = useState("");

  const choices = partChoices(
    saved,
    SUGGESTED_PARTS.map((key) => t(`suggestions.${key}`)),
    value,
  );
  const chosen = new Set(
    value.map((part) => part.name.trim().toLocaleLowerCase()),
  );
  const kept = new Set(value.map((part) => part.id));
  const leavingChecks = saved.filter(
    (part) => part.scheduleCount > 0 && !kept.has(part.id),
  );

  // Also on blur, so a name typed before Save is never silently dropped.
  function commitDraft() {
    const next = addPart(value, saved, draft);
    if (next !== value) onChange([...next]);
    setDraft("");
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Enter adds the part; it must not submit the whole sheet.
    if (event.key !== "Enter") return;
    event.preventDefault();
    commitDraft();
  }

  return (
    <Field>
      <FieldTitle id={`${id}-label`}>{t("label")}</FieldTitle>
      <div
        role="group"
        aria-labelledby={`${id}-label`}
        className="flex flex-wrap gap-1.5"
      >
        {choices.map((name) => {
          const pressed = chosen.has(name.trim().toLocaleLowerCase());
          const Icon = pressed ? CheckIcon : PlusIcon;
          return (
            <Toggle
              key={name}
              variant="outline"
              size="sm"
              pressed={pressed}
              onPressedChange={() => onChange(togglePart(value, saved, name))}
              className={cn(
                CHIP_CLASS,
                "border-dashed border-foreground/25 text-muted-foreground aria-pressed:border-solid aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-foreground aria-pressed:hover:bg-primary/15",
              )}
            >
              <Icon data-icon="inline-start" aria-hidden />
              {name}
            </Toggle>
          );
        })}
        <label
          className={cn(
            CHIP_CLASS,
            "inline-flex items-center gap-0.5 border border-dashed border-foreground/25 px-2 text-muted-foreground focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50",
          )}
        >
          <PlusIcon className="size-4 shrink-0" aria-hidden />
          <Input
            id={id}
            value={draft}
            maxLength={TARGET_NAME_MAX_LENGTH}
            placeholder={t("placeholder")}
            aria-label={t("otherLabel")}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={handleKeyDown}
            onBlur={commitDraft}
            className="h-full w-28 rounded-none border-0 bg-transparent px-1 text-foreground shadow-none focus-visible:ring-0 dark:bg-transparent"
          />
        </label>
      </div>
      {leavingChecks.length > 0 ? (
        <FieldDescription className="text-warning-strong">
          {t("leavingChecks", {
            count: leavingChecks.length,
            names: leavingChecks.map((part) => part.name).join(", "),
          })}
        </FieldDescription>
      ) : null}
    </Field>
  );
}
