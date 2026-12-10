import { z } from "zod";
import { addCalendarDays, isCalendarDate } from "../lib/calendar-date.js";

export const MEASUREMENT_UNITS = {
  celsius: { decimals: 1, min: -99.9, max: 99.9 },
  ph: { decimals: 2, min: 0, max: 14 },
  percent: { decimals: 1, min: 0, max: 100 },
  ppm: { decimals: 0, min: 0, max: 1_000_000 },
  water_activity: { decimals: 3, min: 0, max: 1 },
  grams: { decimals: 0, min: 0, max: 1_000_000 },
  kilograms: { decimals: 2, min: 0, max: 100_000 },
  minutes: { decimals: 0, min: 0, max: 10_080 },
} as const;

export const MEASUREMENT_UNIT_VALUES = [
  "celsius",
  "ph",
  "percent",
  "ppm",
  "water_activity",
  "grams",
  "kilograms",
  "minutes",
] as const;

export const measurementUnitSchema = z.enum(MEASUREMENT_UNIT_VALUES);

export type MeasurementUnit = z.infer<typeof measurementUnitSchema>;

/** What a measurement field measures; ids are never renamed or removed and a parameter's unit never changes. */
export const MEASUREMENT_PARAMETERS = {
  temperature: { unit: "celsius", itemRange: true },
  humidity: { unit: "percent", itemRange: true },
  ph: { unit: "ph", itemRange: false },
  concentration: { unit: "ppm", itemRange: false },
  water_activity: { unit: "water_activity", itemRange: false },
  weight_g: { unit: "grams", itemRange: false },
  weight_kg: { unit: "kilograms", itemRange: false },
  duration: { unit: "minutes", itemRange: false },
} as const satisfies Record<
  string,
  { unit: MeasurementUnit; itemRange: boolean }
>;

export const MEASUREMENT_PARAMETER_VALUES = [
  "temperature",
  "humidity",
  "ph",
  "concentration",
  "water_activity",
  "weight_g",
  "weight_kg",
  "duration",
] as const satisfies readonly (keyof typeof MEASUREMENT_PARAMETERS)[];

export const measurementParameterSchema = z.enum(MEASUREMENT_PARAMETER_VALUES);

export type MeasurementParameter = z.infer<typeof measurementParameterSchema>;

export const DEFAULT_MEASUREMENT_PARAMETER: MeasurementParameter =
  "temperature";

export function parameterUnit(
  parameter: MeasurementParameter,
): MeasurementUnit {
  return MEASUREMENT_PARAMETERS[parameter].unit;
}

/** The parameters an equipment or area may hold its own range for; the rest are judged by the form's default. */
export const ITEM_RANGE_PARAMETERS: readonly MeasurementParameter[] =
  MEASUREMENT_PARAMETER_VALUES.filter(
    (parameter) => MEASUREMENT_PARAMETERS[parameter].itemRange,
  );

export const FORM_CATEGORY = {
  TEMPERATURE: "temperature",
  CLEANING: "cleaning",
  HYGIENE: "hygiene",
  PEST_CONTROL: "pest_control",
  GOODS_IN: "goods_in",
} as const;

export const FORM_CATEGORY_VALUES = [
  FORM_CATEGORY.TEMPERATURE,
  FORM_CATEGORY.CLEANING,
  FORM_CATEGORY.HYGIENE,
  FORM_CATEGORY.PEST_CONTROL,
  FORM_CATEGORY.GOODS_IN,
] as const;

export const formCategorySchema = z.enum(FORM_CATEGORY_VALUES);

export type FormCategory = z.infer<typeof formCategorySchema>;

export const FORM_APPLIES_TO = {
  /** One check per item a task picks: equipment, areas and components in any mix. */
  PER_ITEM: "per_item",
  /** One check per time slot, for no item. */
  LOCATION: "location",
} as const;

export const FORM_APPLIES_TO_VALUES = [
  FORM_APPLIES_TO.PER_ITEM,
  FORM_APPLIES_TO.LOCATION,
] as const;

export const formAppliesToSchema = z.enum(FORM_APPLIES_TO_VALUES);

export type FormAppliesTo = z.infer<typeof formAppliesToSchema>;

export type TemplateTargetsIssue = "targets_required" | "targets_not_allowed";

/** A per-item form's task needs something to check; a whole-location form's task checks nothing. */
export function checkTemplateTargets(
  appliesTo: FormAppliesTo,
  targetCount: number,
): TemplateTargetsIssue | null {
  if (appliesTo === FORM_APPLIES_TO.LOCATION) {
    return targetCount === 0 ? null : "targets_not_allowed";
  }
  return targetCount === 0 ? "targets_required" : null;
}

export const FIELD_TYPE = {
  CHECKBOX: "checkbox",
  MEASUREMENT: "measurement",
  CHOICE: "choice",
  TEXT: "text",
  DATE: "date",
} as const;

export const fieldTypeSchema = z.enum([
  FIELD_TYPE.CHECKBOX,
  FIELD_TYPE.MEASUREMENT,
  FIELD_TYPE.CHOICE,
  FIELD_TYPE.TEXT,
  FIELD_TYPE.DATE,
]);

export type FieldType = z.infer<typeof fieldTypeSchema>;

export const CORRECTIVE_ACTION_MODE = {
  REQUIRED_ON_FAIL: "required_on_fail",
  /** Asked on a failed check but may be skipped; the builder no longer writes it. */
  OPTIONAL: "optional",
  OFF: "off",
} as const;

export const correctiveActionModeSchema = z.enum([
  CORRECTIVE_ACTION_MODE.REQUIRED_ON_FAIL,
  CORRECTIVE_ACTION_MODE.OPTIONAL,
  CORRECTIVE_ACTION_MODE.OFF,
]);

export type CorrectiveActionMode = z.infer<typeof correctiveActionModeSchema>;

export const RECORD_RESULT = {
  PASS: "pass",
  FAIL: "fail",
  NOT_EVALUATED: "not_evaluated",
} as const;

export const recordResultSchema = z.enum([
  RECORD_RESULT.PASS,
  RECORD_RESULT.FAIL,
  RECORD_RESULT.NOT_EVALUATED,
]);

export type RecordResult = z.infer<typeof recordResultSchema>;

export const FORM_MAX_FIELDS = 50;
export const CHOICE_MIN_OPTIONS = 2;
export const CHOICE_MAX_OPTIONS = 30;
export const TEXT_ANSWER_MAX_LENGTH = 2000;
export const CORRECTIVE_ACTION_MAX_LENGTH = 1000;
export const CORRECTIVE_MAX_ANSWERS = 8;
export const CORRECTIVE_ANSWER_LABEL_MAX_LENGTH = 80;
/** Mirrored by the `forms_name_length` check in the database. */
export const FORM_NAME_MAX_LENGTH = 200;
export const FORM_FIELD_LABEL_MAX_LENGTH = 200;
export const FORM_FIELD_HELP_MAX_LENGTH = 500;
export const CHOICE_OPTION_LABEL_MAX_LENGTH = 200;

/** Builders mint these once and keep them across versions; answers are keyed by them. */
export const formElementIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, {
  error: "Ids may contain letters, digits, _ and - (at most 40)",
});

const fieldLabelSchema = z
  .string()
  .trim()
  .min(1)
  .max(FORM_FIELD_LABEL_MAX_LENGTH);

export const measurementLimitsSchema = z.object({
  min: z.number().nullable(),
  max: z.number().nullable(),
});

export type MeasurementLimits = z.infer<typeof measurementLimitsSchema>;

export const NO_LIMITS: MeasurementLimits = { min: null, max: null };

/** One entry per measurement field: the limits an occurrence was created with. */
export const resolvedLimitsSchema = z.record(
  formElementIdSchema,
  measurementLimitsSchema,
);

export type ResolvedLimits = z.infer<typeof resolvedLimitsSchema>;

function hasAtMostDecimals(value: number, decimals: number): boolean {
  const scaled = value * 10 ** decimals;
  return Math.abs(scaled - Math.round(scaled)) < 1e-6;
}

export function isValidMeasurementValue(
  value: number,
  unit: MeasurementUnit,
): boolean {
  const spec = MEASUREMENT_UNITS[unit];
  return (
    Number.isFinite(value) &&
    value >= spec.min &&
    value <= spec.max &&
    hasAtMostDecimals(value, spec.decimals)
  );
}

export type LimitsIssue = "min_out_of_range" | "max_out_of_range" | "order";

export function checkMeasurementLimits(
  limits: MeasurementLimits,
  unit: MeasurementUnit,
): LimitsIssue[] {
  const issues: LimitsIssue[] = [];

  if (limits.min !== null && !isValidMeasurementValue(limits.min, unit)) {
    issues.push("min_out_of_range");
  }
  if (limits.max !== null && !isValidMeasurementValue(limits.max, unit)) {
    issues.push("max_out_of_range");
  }
  if (limits.min !== null && limits.max !== null && limits.min >= limits.max) {
    issues.push("order");
  }

  return issues;
}

const LIMITS_ISSUE_MESSAGE: Record<LimitsIssue, string> = {
  min_out_of_range: "Minimum is outside the unit's range or precision",
  max_out_of_range: "Maximum is outside the unit's range or precision",
  order: "Minimum must be less than maximum",
};

export function limitsIssueMessage(issue: LimitsIssue): string {
  return LIMITS_ISSUE_MESSAGE[issue];
}

/** An item's own allowed range per parameter; a measurement field of that parameter is judged by it instead of its default. */
export const itemLimitsSchema = z
  .partialRecord(measurementParameterSchema, measurementLimitsSchema)
  .superRefine((limits, ctx) => {
    for (const parameter of MEASUREMENT_PARAMETER_VALUES) {
      const range = limits[parameter];
      if (!range) continue;
      if (!MEASUREMENT_PARAMETERS[parameter].itemRange) {
        ctx.addIssue({
          code: "custom",
          message: "This measurement always uses the form's own limits",
          path: [parameter],
        });
      }
      if (range.min === null && range.max === null) {
        ctx.addIssue({
          code: "custom",
          message: "Set a minimum, a maximum or both",
          path: [parameter],
        });
      }
      for (const issue of checkMeasurementLimits(
        range,
        parameterUnit(parameter),
      )) {
        ctx.addIssue({
          code: "custom",
          message: limitsIssueMessage(issue),
          path: [parameter, issue === "max_out_of_range" ? "max" : "min"],
        });
      }
    }
  });

export type ItemLimits = z.infer<typeof itemLimitsSchema>;

const fieldBaseShape = {
  id: formElementIdSchema,
  label: fieldLabelSchema,
  help: z.string().trim().max(FORM_FIELD_HELP_MAX_LENGTH).optional(),
  required: z.boolean(),
};

export const checkboxFieldSchema = z.object({
  ...fieldBaseShape,
  type: z.literal(FIELD_TYPE.CHECKBOX),
});

export const measurementFieldSchema = z.object({
  ...fieldBaseShape,
  type: z.literal(FIELD_TYPE.MEASUREMENT),
  parameter: measurementParameterSchema,
  unit: measurementUnitSchema,
  limits: measurementLimitsSchema,
});

export const choiceOptionSchema = z.object({
  id: formElementIdSchema,
  label: z.string().trim().min(1).max(CHOICE_OPTION_LABEL_MAX_LENGTH),
  fails: z.boolean(),
});

export const choiceFieldSchema = z.object({
  ...fieldBaseShape,
  type: z.literal(FIELD_TYPE.CHOICE),
  multiple: z.boolean(),
  options: z
    .array(choiceOptionSchema)
    .min(CHOICE_MIN_OPTIONS, {
      error: `A choice needs at least ${CHOICE_MIN_OPTIONS} options`,
    })
    .max(CHOICE_MAX_OPTIONS),
});

export const textFieldSchema = z.object({
  ...fieldBaseShape,
  type: z.literal(FIELD_TYPE.TEXT),
  multiline: z.boolean(),
});

export const dateFieldSchema = z.object({
  ...fieldBaseShape,
  type: z.literal(FIELD_TYPE.DATE),
});

export const formFieldSchema = z.discriminatedUnion("type", [
  checkboxFieldSchema,
  measurementFieldSchema,
  choiceFieldSchema,
  textFieldSchema,
  dateFieldSchema,
]);

export type FormField = z.infer<typeof formFieldSchema>;
export type CheckboxField = z.infer<typeof checkboxFieldSchema>;
export type MeasurementField = z.infer<typeof measurementFieldSchema>;
export type ChoiceField = z.infer<typeof choiceFieldSchema>;
export type ChoiceOption = z.infer<typeof choiceOptionSchema>;
export type TextField = z.infer<typeof textFieldSchema>;
export type DateField = z.infer<typeof dateFieldSchema>;

export const correctiveAnswerSchema = z.object({
  id: formElementIdSchema,
  label: z.string().trim().min(1).max(CORRECTIVE_ANSWER_LABEL_MAX_LENGTH),
});

export type CorrectiveAnswer = z.infer<typeof correctiveAnswerSchema>;

export const correctiveSettingsSchema = z.object({
  answers: z.array(correctiveAnswerSchema).max(CORRECTIVE_MAX_ANSWERS),
  multiple: z.boolean(),
  allowNote: z.boolean(),
});

export type CorrectiveSettings = z.infer<typeof correctiveSettingsSchema>;

/** What a definition published before forms could define their own answers behaves as. */
export const DEFAULT_CORRECTIVE_SETTINGS: CorrectiveSettings = {
  answers: [],
  multiple: true,
  allowNote: true,
};

export const formDefinitionSchema = z
  .object({
    fields: z.array(formFieldSchema).max(FORM_MAX_FIELDS),
    correctiveAction: correctiveActionModeSchema,
    corrective: correctiveSettingsSchema.optional(),
  })
  .superRefine((definition, ctx) => {
    const seenFieldIds = new Set<string>();

    if (definition.corrective) {
      const { answers, allowNote } = definition.corrective;
      const seenAnswerIds = new Set<string>();
      answers.forEach((answer, index) => {
        if (seenAnswerIds.has(answer.id)) {
          ctx.addIssue({
            code: "custom",
            message: "Corrective answer ids must be unique",
            path: ["corrective", "answers", index, "id"],
          });
        }
        seenAnswerIds.add(answer.id);
      });
      if (!allowNote && answers.length === 0) {
        ctx.addIssue({
          code: "custom",
          message: "A form without a note needs at least one corrective answer",
          path: ["corrective", "answers"],
        });
      }
    }

    definition.fields.forEach((field, index) => {
      if (seenFieldIds.has(field.id)) {
        ctx.addIssue({
          code: "custom",
          message: "Field ids must be unique",
          path: ["fields", index, "id"],
        });
      }
      seenFieldIds.add(field.id);

      if (field.type === FIELD_TYPE.MEASUREMENT) {
        if (field.unit !== parameterUnit(field.parameter)) {
          ctx.addIssue({
            code: "custom",
            message: "The unit must be the measurement's own unit",
            path: ["fields", index, "unit"],
          });
        }
        for (const issue of checkMeasurementLimits(field.limits, field.unit)) {
          ctx.addIssue({
            code: "custom",
            message: limitsIssueMessage(issue),
            path: [
              "fields",
              index,
              "limits",
              issue === "max_out_of_range" ? "max" : "min",
            ],
          });
        }
      }

      if (field.type === FIELD_TYPE.CHOICE) {
        const seenOptionIds = new Set<string>();
        field.options.forEach((option, optionIndex) => {
          if (seenOptionIds.has(option.id)) {
            ctx.addIssue({
              code: "custom",
              message: "Option ids must be unique within a field",
              path: ["fields", index, "options", optionIndex, "id"],
            });
          }
          seenOptionIds.add(option.id);
        });
      }
    });
  });

export type FormDefinition = z.infer<typeof formDefinitionSchema>;

export function isCalendarDateString(value: string): boolean {
  return isCalendarDate(value) && addCalendarDays(value, 0) === value;
}

const formNameSchema = z.string().trim().min(1).max(FORM_NAME_MAX_LENGTH);

export const createFormSchema = z.object({
  name: formNameSchema,
  category: formCategorySchema,
  appliesTo: formAppliesToSchema,
  /** Staff can log it from Today whenever it happens, at every location. */
  onDemand: z.boolean().default(false),
  definition: formDefinitionSchema,
});

export type CreateFormInput = z.infer<typeof createFormSchema>;

export const updateFormSchema = z.object({
  name: formNameSchema,
  category: formCategorySchema,
  appliesTo: formAppliesToSchema,
  /** Left out, the form keeps its current setting. */
  onDemand: z.boolean().optional(),
});

export type UpdateFormInput = z.infer<typeof updateFormSchema>;

export const createFormVersionSchema = z.object({
  definition: formDefinitionSchema,
});

export type CreateFormVersionInput = z.infer<typeof createFormVersionSchema>;

export const formIdParamSchema = z.object({
  formId: z.uuid(),
});

export const formVersionResponseSchema = z.object({
  id: z.uuid(),
  formId: z.uuid(),
  version: z.int().positive(),
  definition: formDefinitionSchema,
  createdAt: z.iso.datetime(),
});

export type FormVersionResponse = z.infer<typeof formVersionResponseSchema>;

export const formResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  category: formCategorySchema,
  appliesTo: formAppliesToSchema,
  onDemand: z.boolean(),
  latestVersion: formVersionResponseSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export type FormResponse = z.infer<typeof formResponseSchema>;

export const formListItemSchema = formResponseSchema.extend({
  /** Active task templates that use the form; only those block deleting it. */
  templateCount: z.int().nonnegative(),
});

export type FormListItem = z.infer<typeof formListItemSchema>;

export const formListResponseSchema = z.object({
  items: z.array(formListItemSchema),
});

export type FormListResponse = z.infer<typeof formListResponseSchema>;

/** What a Today or Records page needs to render answers recorded against one version. */
export const formVersionSummarySchema = z.object({
  id: z.uuid(),
  formId: z.uuid(),
  formName: z.string(),
  category: formCategorySchema,
  appliesTo: formAppliesToSchema,
  onDemand: z.boolean(),
  version: z.int().positive(),
  /** When this version was published: the edition date a printed journal shows. */
  publishedAt: z.iso.datetime(),
  definition: formDefinitionSchema,
});

export type FormVersionSummary = z.infer<typeof formVersionSummarySchema>;

export const formVersionSummaryMapSchema = z.record(
  z.uuid(),
  formVersionSummarySchema,
);

export type FormVersionSummaryMap = z.infer<typeof formVersionSummaryMapSchema>;
