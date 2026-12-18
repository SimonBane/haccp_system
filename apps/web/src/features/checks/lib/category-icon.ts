import {
  CHECK_CATEGORY,
  type FieldType,
  type CheckCategory,
  type MeasurementUnit,
} from "@haccp/shared";
import {
  BugIcon,
  CalendarIcon,
  CheckSquareIcon,
  ClipboardCheckIcon,
  DropletIcon,
  FlaskConicalIcon,
  GaugeIcon,
  HandIcon,
  ListChecksIcon,
  PercentIcon,
  SparklesIcon,
  ThermometerIcon,
  TimerIcon,
  TruckIcon,
  TypeIcon,
  WeightIcon,
  type LucideIcon,
} from "lucide-react";

export const CHECK_CATEGORY_ICONS: Record<CheckCategory, LucideIcon> = {
  [CHECK_CATEGORY.TEMPERATURE]: ThermometerIcon,
  [CHECK_CATEGORY.CLEANING]: SparklesIcon,
  [CHECK_CATEGORY.HYGIENE]: HandIcon,
  [CHECK_CATEGORY.PEST_CONTROL]: BugIcon,
  [CHECK_CATEGORY.GOODS_IN]: TruckIcon,
};

/** For a check whose form is not loaded, so there is no category to pick from. */
export const FALLBACK_CHECK_ICON: LucideIcon = ClipboardCheckIcon;

export const FIELD_TYPE_ICONS: Record<FieldType, LucideIcon> = {
  checkbox: CheckSquareIcon,
  measurement: GaugeIcon,
  choice: ListChecksIcon,
  text: TypeIcon,
  date: CalendarIcon,
};

/** Ppm has no fitting glyph, so it keeps the generic measurement gauge. */
export const MEASUREMENT_UNIT_ICONS: Record<MeasurementUnit, LucideIcon> = {
  celsius: ThermometerIcon,
  ph: FlaskConicalIcon,
  percent: PercentIcon,
  ppm: FIELD_TYPE_ICONS.measurement,
  water_activity: DropletIcon,
  grams: WeightIcon,
  kilograms: WeightIcon,
  minutes: TimerIcon,
};
