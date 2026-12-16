"use client";

import {
  CHECK_CATEGORY_VALUES,
  CHECK_NAME_MAX_LENGTH,
  type CheckCategory,
} from "@haccp/shared";
import { useTranslations } from "next-intl";
import { CharacterCount } from "@/components/character-count";
import {
  REQUIRED_LABEL_CLASS,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CHECK_CATEGORY_ICONS } from "../../lib/category-icon";
import type { BuilderIssues, BuilderState } from "../../lib/check-builder";

type Props = {
  idPrefix: string;
  state: BuilderState;
  issues: BuilderIssues | null;
  nameTaken: boolean;
  /** A blank form opens here with the cursor in the name. */
  autoFocusName: boolean;
  onPatch: (patch: Partial<BuilderState>) => void;
};

/** The check's own details: its name and category. */
export function CheckSettingsFields({
  idPrefix,
  state,
  issues,
  nameTaken,
  autoFocusName,
  onPatch,
}: Props) {
  const t = useTranslations("ChecksPage.builder");
  const tChecks = useTranslations("Checks");
  const nameInvalid = Boolean(issues?.name) || nameTaken;
  const categoryItems = CHECK_CATEGORY_VALUES.map((category) => ({
    value: category,
    label: tChecks(`categories.${category}`),
  }));

  return (
    <div className="flex flex-col gap-6">
      <Field data-invalid={nameInvalid}>
        <div className="flex items-baseline justify-between gap-3">
          <FieldLabel
            htmlFor={`${idPrefix}-name`}
            className={REQUIRED_LABEL_CLASS}
          >
            {t("nameLabel")}
          </FieldLabel>
          <CharacterCount value={state.name} max={CHECK_NAME_MAX_LENGTH} />
        </div>
        <Input
          id={`${idPrefix}-name`}
          value={state.name}
          maxLength={CHECK_NAME_MAX_LENGTH}
          placeholder={t("namePlaceholder")}
          aria-invalid={nameInvalid}
          autoFocus={autoFocusName}
          onChange={(event) => onPatch({ name: event.target.value })}
        />
        {issues?.name ? (
          <FieldError errors={[{ message: t("errors.name") }]} />
        ) : nameTaken ? (
          <FieldError errors={[{ message: t("errors.nameTaken") }]} />
        ) : (
          <FieldDescription>{t("nameHint")}</FieldDescription>
        )}
      </Field>

      <Field data-invalid={Boolean(issues?.category)}>
        <FieldLabel
          htmlFor={`${idPrefix}-category`}
          className={REQUIRED_LABEL_CLASS}
        >
          {t("categoryLabel")}
        </FieldLabel>
        <Select
          items={categoryItems}
          value={state.category || null}
          onValueChange={(value) => {
            if (value) onPatch({ category: value });
          }}
        >
          <SelectTrigger
            id={`${idPrefix}-category`}
            aria-invalid={Boolean(issues?.category)}
            className="w-full"
          >
            <SelectValue>
              {(value: CheckCategory | null) => {
                if (!value) return t("categoryPlaceholder");
                const Icon = CHECK_CATEGORY_ICONS[value];
                return (
                  <span className="flex items-center gap-2">
                    <Icon className="size-4" aria-hidden />
                    {tChecks(`categories.${value}`)}
                  </span>
                );
              }}
            </SelectValue>
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false}>
            <SelectGroup>
              {categoryItems.map((item) => {
                const Icon = CHECK_CATEGORY_ICONS[item.value];
                return (
                  <SelectItem key={item.value} value={item.value}>
                    <Icon aria-hidden />
                    {item.label}
                  </SelectItem>
                );
              })}
            </SelectGroup>
          </SelectContent>
        </Select>
        {issues?.category ? (
          <FieldError errors={[{ message: t("errors.category") }]} />
        ) : null}
      </Field>
    </div>
  );
}
