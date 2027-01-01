"use client";

import {
  FIELD_TYPE,
  TEXT_ANSWER_MAX_LENGTH,
  type ChoiceField,
  type FormDefinition,
  type FormField,
  type MeasurementField,
  type ResolvedLimits,
} from "@haccp/shared";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { DatePicker } from "@/components/date-picker";
import { Checkbox } from "@/components/ui/checkbox";
import {
  REQUIRED_LABEL_CLASS,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldTitle,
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
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useAnswerFormat } from "../hooks/use-answer-format";
import {
  limitsFor,
  measurementDraftValue,
  type AnswerDraft,
  type DraftIssue,
  type FieldDraft,
} from "../lib/answer-draft";
import { measurementVerdict } from "../lib/measurement";
import { ChoiceToggles } from "./choice-toggles";
import { LimitChip } from "./limit-chip";
import { MeasurementInput } from "./measurement-input";

/** A question and its hint read as one block, so the hint never pushes the control away. */
const HINTED_LABEL_CLASS = "flex min-w-0 flex-col gap-0.5";

/** Above this a row of toggles wraps badly on a phone, so a single choice becomes a select. */
const CHOICE_TOGGLE_MAX_OPTIONS = 5;

type AnswerFieldsProps = {
  idPrefix: string;
  definition: FormDefinition;
  limits: ResolvedLimits;
  draft: AnswerDraft;
  issues: Record<string, DraftIssue>;
  separator: string;
  onChange: (fieldId: string, next: FieldDraft) => void;
};

export function AnswerFields({
  idPrefix,
  definition,
  limits,
  draft,
  issues,
  separator,
  onChange,
}: AnswerFieldsProps) {
  return (
    <div className="flex flex-col gap-5">
      {definition.fields.map((field) => (
        <AnswerField
          key={field.id}
          id={`${idPrefix}-${field.id}`}
          field={field}
          limits={limits}
          entry={draft[field.id]}
          issue={issues[field.id] ?? null}
          separator={separator}
          onChange={(next) => onChange(field.id, next)}
        />
      ))}
    </div>
  );
}

type AnswerFieldProps = {
  id: string;
  field: FormField;
  limits: ResolvedLimits;
  entry: FieldDraft | undefined;
  issue: DraftIssue | null;
  separator: string;
  onChange: (next: FieldDraft) => void;
};

function AnswerField({
  id,
  field,
  limits,
  entry,
  issue,
  separator,
  onChange,
}: AnswerFieldProps) {
  const t = useTranslations("Checks");
  const errorMessage = issue
    ? issue === "required"
      ? t("answerValidation.required")
      : t(`answerValidation.invalid.${field.type}`)
    : null;
  const help = field.help ? (
    <FieldDescription className="leading-snug">{field.help}</FieldDescription>
  ) : null;
  const error = errorMessage ? (
    <FieldError errors={[{ message: errorMessage }]} />
  ) : null;

  if (field.type === FIELD_TYPE.CHECKBOX) {
    const checked = entry?.type === FIELD_TYPE.CHECKBOX && entry.value;
    return (
      <Field data-invalid={Boolean(issue)}>
        <FieldLabel
          htmlFor={id}
          className="min-h-(--control-h) w-full cursor-pointer items-center gap-2.5 rounded-md border border-input px-2.5 py-1.5 shadow-xs transition-[color,box-shadow] has-[:focus-visible]:border-ring has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50"
        >
          {/* The row shows keyboard focus; a click must not ring the box. */}
          <Checkbox
            id={id}
            className="focus:border-input focus:ring-0 aria-invalid:focus:border-destructive aria-invalid:focus:ring-3 data-checked:focus:border-primary"
            checked={checked}
            aria-invalid={Boolean(issue)}
            onCheckedChange={(next) =>
              onChange({ type: FIELD_TYPE.CHECKBOX, value: next === true })
            }
          />
          <span
            className={cn("flex-1", field.required && REQUIRED_LABEL_CLASS)}
          >
            {field.label}
          </span>
        </FieldLabel>
        {error}
      </Field>
    );
  }

  if (field.type === FIELD_TYPE.MEASUREMENT) {
    return (
      <MeasurementAnswer
        id={id}
        field={field}
        limits={limits}
        entry={entry}
        invalid={Boolean(issue)}
        separator={separator}
        onChange={onChange}
        help={help}
        error={error}
      />
    );
  }

  if (field.type === FIELD_TYPE.CHOICE) {
    return (
      <ChoiceAnswer
        id={id}
        field={field}
        selected={entry?.type === FIELD_TYPE.CHOICE ? entry.value : []}
        invalid={Boolean(issue)}
        onChange={(value) => onChange({ type: FIELD_TYPE.CHOICE, value })}
        help={help}
        error={error}
      />
    );
  }

  const value =
    entry?.type === FIELD_TYPE.TEXT || entry?.type === FIELD_TYPE.DATE
      ? entry.value
      : "";

  return (
    <Field data-invalid={Boolean(issue)}>
      <div className={HINTED_LABEL_CLASS}>
        <FieldLabel
          id={`${id}-label`}
          htmlFor={id}
          className={field.required ? REQUIRED_LABEL_CLASS : undefined}
        >
          {field.label}
        </FieldLabel>
        {help}
      </div>
      {field.type === FIELD_TYPE.TEXT && field.multiline ? (
        <Textarea
          id={id}
          value={value}
          maxLength={TEXT_ANSWER_MAX_LENGTH}
          aria-invalid={Boolean(issue)}
          className="min-h-20"
          onChange={(event) =>
            onChange({ type: FIELD_TYPE.TEXT, value: event.target.value })
          }
        />
      ) : field.type === FIELD_TYPE.TEXT ? (
        <Input
          id={id}
          value={value}
          maxLength={TEXT_ANSWER_MAX_LENGTH}
          aria-invalid={Boolean(issue)}
          onChange={(event) =>
            onChange({ type: FIELD_TYPE.TEXT, value: event.target.value })
          }
        />
      ) : (
        <DatePicker
          id={id}
          labelId={`${id}-label`}
          value={value}
          invalid={Boolean(issue)}
          placeholder={t("datePlaceholder")}
          clearLabel={field.required ? undefined : t("dateClear")}
          onChange={(next) => onChange({ type: FIELD_TYPE.DATE, value: next })}
        />
      )}
      {error}
    </Field>
  );
}

function MeasurementAnswer({
  id,
  field,
  limits,
  entry,
  invalid,
  separator,
  onChange,
  help,
  error,
}: {
  id: string;
  field: MeasurementField;
  limits: ResolvedLimits;
  entry: FieldDraft | undefined;
  invalid: boolean;
  separator: string;
  onChange: (next: FieldDraft) => void;
  help: ReactNode;
  error: ReactNode;
}) {
  const t = useTranslations("Checks");
  const format = useAnswerFormat();
  const draft =
    entry?.type === FIELD_TYPE.MEASUREMENT
      ? entry
      : { type: FIELD_TYPE.MEASUREMENT, sign: 1 as const, digits: "" };
  const fieldLimits = limitsFor(field, limits);
  const verdict = measurementVerdict(measurementDraftValue(draft), fieldLimits);
  const limitsText = format.limits(fieldLimits, field.unit);
  const statusId = `${id}-status`;

  return (
    <Field data-invalid={invalid}>
      <div className="flex items-center justify-between gap-3">
        <div className={HINTED_LABEL_CLASS}>
          <FieldLabel
            htmlFor={id}
            className={field.required ? REQUIRED_LABEL_CLASS : undefined}
          >
            {field.label}
          </FieldLabel>
          {help}
        </div>
        {limitsText ? (
          <LimitChip
            limits={limitsText}
            unit={field.unit}
            label={t("measurement.allowed", { limits: limitsText })}
            verdict={verdict}
          />
        ) : null}
      </div>
      <MeasurementInput
        id={id}
        unit={field.unit}
        symbol={format.symbol(field.unit)}
        draft={draft}
        separator={separator}
        verdict={verdict}
        invalid={invalid}
        describedById={statusId}
        signLabel={t("measurement.signToggle")}
        onChange={(next) => onChange({ type: FIELD_TYPE.MEASUREMENT, ...next })}
      />
      <div id={statusId} aria-live="polite" className="sr-only">
        {verdict === "pass"
          ? t("measurement.withinLimits")
          : verdict === "fail"
            ? t("measurement.outsideLimits")
            : null}
      </div>
      {error}
    </Field>
  );
}

function ChoiceAnswer({
  id,
  field,
  selected,
  invalid,
  onChange,
  help,
  error,
}: {
  id: string;
  field: ChoiceField;
  selected: string[];
  invalid: boolean;
  onChange: (value: string[]) => void;
  help: ReactNode;
  error: ReactNode;
}) {
  const t = useTranslations("Checks");
  const labelClass = field.required ? REQUIRED_LABEL_CLASS : undefined;

  if (field.multiple) {
    return (
      <Field data-invalid={invalid}>
        <div className={HINTED_LABEL_CLASS}>
          <FieldTitle className={labelClass}>{field.label}</FieldTitle>
          {help}
        </div>
        <div className="flex flex-col gap-2">
          {field.options.map((option) => {
            const optionId = `${id}-${option.id}`;
            const checked = selected.includes(option.id);
            return (
              <FieldLabel
                key={option.id}
                htmlFor={optionId}
                className="w-full items-center gap-3 rounded-lg border px-3 py-2.5"
              >
                <Checkbox
                  id={optionId}
                  checked={checked}
                  aria-invalid={invalid}
                  onCheckedChange={(next) =>
                    onChange(
                      next
                        ? [...selected, option.id]
                        : selected.filter((value) => value !== option.id),
                    )
                  }
                />
                <span className="flex-1">{option.label}</span>
              </FieldLabel>
            );
          })}
        </div>
        {error}
      </Field>
    );
  }

  if (field.options.length > CHOICE_TOGGLE_MAX_OPTIONS) {
    return (
      <Field data-invalid={invalid}>
        <div className={HINTED_LABEL_CLASS}>
          <FieldLabel htmlFor={id} className={labelClass}>
            {field.label}
          </FieldLabel>
          {help}
        </div>
        <Select
          items={field.options.map((option) => ({
            label: option.label,
            value: option.id,
          }))}
          value={selected[0] ?? null}
          onValueChange={(value: unknown) =>
            onChange(typeof value === "string" ? [value] : [])
          }
        >
          <SelectTrigger id={id} aria-invalid={invalid} className="w-full">
            <SelectValue placeholder={t("choicePlaceholder")} />
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false}>
            <SelectGroup>
              {field.options.map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        {error}
      </Field>
    );
  }

  return (
    <Field data-invalid={invalid}>
      <div className={HINTED_LABEL_CLASS}>
        <FieldTitle id={`${id}-label`} className={labelClass}>
          {field.label}
        </FieldTitle>
        {help}
      </div>
      <ChoiceToggles
        labelledBy={`${id}-label`}
        options={field.options}
        selected={selected}
        invalid={invalid}
        onChange={(next) => onChange(next.slice(-1))}
      />
      {error}
    </Field>
  );
}
