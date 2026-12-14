"use client";

import {
  API_ERROR_CODE,
  CORRECTIVE_ACTION_MODE,
  FORM_APPLIES_TO,
  getMeasurementFields,
  targetDisplayName,
  type FieldType,
  type FormResponse,
  type TargetInput,
  type TargetResponse,
  type TaskTemplateResponse,
} from "@haccp/shared";
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowUpIcon,
  CircleAlertIcon,
  CopyIcon,
  EyeIcon,
  MapPinIcon,
  PencilIcon,
  PlusIcon,
  SaveIcon,
  Trash2Icon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { MobileHeaderTitle } from "@/components/layout/shell-slots";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ResponsiveAlertDialog } from "@/components/ui/responsive-alert-dialog";
import { ResponsiveFormDialog } from "@/components/ui/responsive-form-dialog";
import { ResponsiveFormSheet } from "@/components/ui/responsive-form-sheet";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useIsMobile } from "@/hooks/use-mobile";
import { useRouter } from "@/i18n/navigation";
import { ApiRequestError } from "@/lib/api-utils";
import { useApiErrorToast } from "@/lib/api/use-api-error-toast";
import {
  LocationStrip,
  WhatRow,
  WhenRow,
} from "@/features/checks/components/plan-rows";
import { WhatPanel } from "@/features/checks/components/what-panel";
import { WhenPanel } from "@/features/checks/components/when-panel";
import { useCheckSave } from "@/features/checks/hooks/use-check-save";
import {
  hasPlanIssues,
  hasSchedulesElsewhere,
  isHeld,
  loadPlan,
  planIssues,
  planSchedules,
  samePlan,
  saveConfirmation,
  shownLocationName,
  stopsEverywhere,
  withoutSchedule,
  type CheckPlan,
  type PlanState,
} from "@/features/checks/lib/check-plan";
import {
  CHECKS_PATH,
  type CheckCard,
  type CheckTab,
} from "@/features/checks/lib/paths";
import { useTargetsMutations } from "@/features/targets/hooks/use-targets-mutations";
import { useTargetsQuery } from "@/features/targets/hooks/use-targets-query";
import type { CreateTargetResult } from "@/features/task-templates/components/builder/target-picker";
import { useTaskTemplatesQuery } from "@/features/task-templates/hooks/use-task-templates-query";
import { applyTargetSelection } from "@/features/task-templates/lib/form-helpers";
import type { TaskDraft } from "@/features/task-templates/lib/task-draft";
import { useLocation, useTenant } from "@/features/tenant/tenant-provider";
import { useCorrectiveSeed } from "../../hooks/use-corrective-seed";
import { useFormsQuery } from "../../hooks/use-forms-query";
import {
  BUILDER_LIMITS,
  chooseCategory,
  correctiveOn,
  createBuilderField,
  duplicateField,
  failRules,
  hasBuilderIssues,
  insertField,
  moveField,
  moveFieldTo,
  restoreField,
  sameBuilderState,
  sameDefinition,
  toBuilderState,
  toDefinition,
  validateBuilder,
  withCorrectiveOn,
  type BuilderField,
  type BuilderState,
} from "../../lib/form-builder";
import { decimalSeparator } from "../../lib/measurement";
import { BuilderDnd } from "./builder-dnd";
import { BuilderInspector, type BuilderSelection } from "./builder-inspector";
import { CorrectiveCard } from "./corrective-card";
import { CorrectiveEditor } from "./corrective-editor";
import { FieldCard } from "./field-card";
import { FieldSettings } from "./field-editor";
import { AddFieldMenu, FieldTypeList } from "./field-palette";
import { FormCard } from "./form-card";
import { FormPreview } from "./form-preview";
import { FormSettingsFields } from "./form-settings-fields";
import { MobileFieldList } from "./mobile-field-list";

const ID_PREFIX = "form-builder";
// The count only earns header space once the limit is close enough to matter.
const NEAR_FIELD_LIMIT = BUILDER_LIMITS.maxFields - 3;
const UNDO_TOAST_MS = 4_000;

type FormBuilderMode =
  | { kind: "create"; initial: BuilderState; onBack?: () => void }
  | { kind: "edit"; form: FormResponse };

type View = CheckTab;
type Sheet = BuilderSelection["kind"] | "add";

function initialState(mode: FormBuilderMode, separator: string): BuilderState {
  if (mode.kind === "create") return mode.initial;
  return toBuilderState(
    {
      name: mode.form.name,
      category: mode.form.category,
      appliesTo: mode.form.appliesTo,
      definition: mode.form.latestVersion.definition,
    },
    separator,
  );
}

type FormBuilderProps = {
  mode: FormBuilderMode;
  initialView?: View;
  initialSchedules?: TaskTemplateResponse[];
  initialTargets?: TargetResponse[];
  initialLocationId?: string;
  /** Opens with this card selected, as the day plan and old schedule links do. */
  initialCard?: CheckCard | null;
};

const VIEW_ICONS = {
  build: PencilIcon,
  preview: EyeIcon,
} as const;

const VIEW_LABEL_KEYS = {
  build: "modeBuild",
  preview: "modePreview",
} as const;

export function FormBuilder({
  mode,
  initialView = "build",
  initialSchedules,
  initialTargets,
  initialLocationId,
  initialCard = null,
}: FormBuilderProps) {
  const t = useTranslations("FormsPage.builder");
  const tForms = useTranslations("Forms");
  const tPlan = useTranslations("ChecksPage.plan");
  const tPublish = useTranslations("FormsPage.publish");
  const locale = useLocale();
  const router = useRouter();
  const isMobile = useIsMobile();
  const showApiError = useApiErrorToast();
  const seed = useCorrectiveSeed();
  const checkSave = useCheckSave();
  const targetMutations = useTargetsMutations();
  const { data: forms } = useFormsQuery();
  const { locations } = useTenant();
  const { locationId, location } = useLocation();
  const schedulesQuery = useTaskTemplatesQuery({
    initialData: initialSchedules,
    initialLocationId,
  });
  const { data: targets } = useTargetsQuery({
    initialData: initialTargets,
    initialLocationId,
  });
  const separator = useMemo(() => decimalSeparator(locale), [locale]);

  const [saved, setSaved] = useState(() => initialState(mode, separator));
  const [builder, setBuilder] = useState(saved);
  const [formId, setFormId] = useState(
    mode.kind === "edit" ? mode.form.id : null,
  );
  const [publishedVersion, setPublishedVersion] = useState<number | null>(
    mode.kind === "edit" ? mode.form.latestVersion.version : null,
  );
  const [formUpdatedAt, setFormUpdatedAt] = useState(
    mode.kind === "edit" ? mode.form.updatedAt : null,
  );
  const [plan, setPlan] = useState<PlanState>(() =>
    loadPlan(
      initialLocationId ?? locationId,
      mode.kind === "edit" && mode.form.onDemand,
      mode.kind === "edit"
        ? (initialSchedules ?? []).filter(
            (item) => item.formId === mode.form.id,
          )
        : [],
    ),
  );
  // Items made from the picker, kept until the targets query refetches with them.
  const [created, setCreated] = useState<TargetResponse[]>([]);
  const [confirmExtras, setConfirmExtras] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const [confirmFields, setConfirmFields] = useState(false);
  // Both counts are kept once their dialog opens: saving zeroes the live ones while it is still closing.
  const [stopCount, setStopCount] = useState(0);
  const [extraCount, setExtraCount] = useState(0);
  // A blank form opens on its details with the cursor in the name; anything else on its first field.
  const [startsBlank] = useState(() => saved.fields.length === 0);
  const [selection, setSelection] = useState<BuilderSelection>(() =>
    initialCard
      ? { kind: initialCard }
      : saved.fields[0]
        ? { kind: "field", id: saved.fields[0].id }
        : { kind: "form" },
  );
  // Only a phone renders sheets, so a desktop ignores this.
  const [sheet, setSheet] = useState<Sheet | null>(
    initialCard ?? (startsBlank ? "form" : null),
  );
  const [view, setViewState] = useState<View>(initialView);
  const [showIssues, setShowIssues] = useState(false);
  const [nameTaken, setNameTaken] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);

  // Another location's unsaved plan stays until discarded; a clean one follows the location.
  if (
    plan.locationId !== locationId &&
    !isHeld(plan, locationId) &&
    schedulesQuery.data
  ) {
    setPlan(
      loadPlan(
        locationId,
        plan.saved.when === "on_demand",
        schedulesQuery.data.filter((item) => item.formId === formId),
      ),
    );
  }
  const locationName = shownLocationName(locations.length, location.name);
  const heldFor = isHeld(plan, locationId)
    ? (locations.find((item) => item.id === plan.locationId)?.name ?? "")
    : null;
  const liveTargets = useMemo(() => {
    const list = targets ?? [];
    const known = new Set(list.map((target) => target.id));
    return [
      ...list,
      ...created.filter(
        (target) => target.locationId === locationId && !known.has(target.id),
      ),
    ];
  }, [targets, created, locationId]);
  const liveTargetIds = useMemo(
    () => new Set(liveTargets.map((target) => target.id)),
    [liveTargets],
  );
  const targetNames = useMemo(() => {
    const byId = new Map(liveTargets.map((target) => [target.id, target]));
    return new Map(
      liveTargets.map((target) => [
        target.id,
        targetDisplayName(
          target,
          target.parentId ? byId.get(target.parentId)?.name : null,
        ),
      ]),
    );
  }, [liveTargets]);
  const itemNames = plan.draft.draft.targets.flatMap(({ targetId }) => {
    const name = targetNames.get(targetId);
    return name === undefined ? [] : [name];
  });
  const itemCount =
    builder.appliesTo === FORM_APPLIES_TO.LOCATION ? 1 : itemNames.length;

  const issues = validateBuilder(builder);
  const planProblems = planIssues(
    plan.draft,
    builder.appliesTo,
    publishedVersion !== null,
    liveTargetIds,
  );
  const hasIssues = hasBuilderIssues(issues) || hasPlanIssues(planProblems);
  const shownIssues = showIssues ? issues : null;
  const shownPlanProblems = showIssues ? planProblems : null;
  const formHasIssues = Boolean(issues.name || issues.category);
  const whatHasIssues = Boolean(issues.appliesTo || planProblems.what);
  const issueCount =
    Object.keys(issues.byField).length +
    (formHasIssues ? 1 : 0) +
    (issues.fields ? 1 : 0) +
    (issues.correctiveLabels || issues.correctiveEmpty ? 1 : 0) +
    (whatHasIssues ? 1 : 0) +
    (planProblems.when || planProblems.window ? 1 : 0);
  const isDirty =
    !sameBuilderState(builder, saved) || !samePlan(plan.draft, plan.saved);
  const definition = useMemo(() => toDefinition(builder), [builder]);
  const savedDefinition = useMemo(() => toDefinition(saved), [saved]);
  const measurementFields = useMemo(
    () => getMeasurementFields(definition),
    [definition],
  );
  const definitionChanged =
    publishedVersion === null || !sameDefinition(definition, savedDefinition);
  const rules = useMemo(() => failRules(builder.fields), [builder.fields]);
  const hasCorrective = correctiveOn(builder);
  const scheduleCountEverywhere =
    forms?.find((form) => form.id === formId)?.templateCount ?? 0;
  const stoppingCount = stopsEverywhere(plan) ? scheduleCountEverywhere : 0;

  const selectedIndex =
    selection.kind === "field"
      ? builder.fields.findIndex((f) => f.id === selection.id)
      : -1;
  const selected = selectedIndex === -1 ? null : builder.fields[selectedIndex];
  const publishedMeasurementIds = useMemo(
    () =>
      new Set(
        publishedVersion === null
          ? []
          : getMeasurementFields(savedDefinition).map((field) => field.id),
      ),
    [publishedVersion, savedDefinition],
  );
  const selectedParameterLocked = selected
    ? publishedMeasurementIds.has(selected.id)
    : false;

  useEffect(() => {
    if (!isDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  // Only a keyboard opening moves focus into the panel; a click leaves it on the canvas.
  const keyboardRef = useRef(false);
  const inspectorRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const onKey = () => {
      keyboardRef.current = true;
    };
    const onPointer = () => {
      keyboardRef.current = false;
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPointer, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPointer, true);
    };
  }, []);

  // Arrow keys move the selected field, unless focus is in a control that uses them itself.
  useEffect(() => {
    if (isMobile || view !== "build" || selection.kind !== "field") return;
    const fieldId = selection.id;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
        return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const card = target?.closest<HTMLElement>("[data-field-select]");
      if (target !== document.body && !card) return;
      event.preventDefault();
      const delta = event.key === "ArrowUp" ? -1 : 1;
      setBuilder((current) => ({
        ...current,
        fields: moveField(
          current.fields,
          current.fields.findIndex((f) => f.id === fieldId),
          delta,
        ),
      }));
      // Reordering moves the card's node, which drops focus; keep it for the next press.
      if (card) requestAnimationFrame(() => card.focus());
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isMobile, view, selection]);

  function patch(next: Partial<BuilderState>) {
    const { category, ...rest } = next;
    setBuilder((current) => {
      const merged = { ...current, ...rest };
      return category
        ? chooseCategory(merged, category, seed(category))
        : merged;
    });
    if (next.name !== undefined) setNameTaken(false);
  }

  function setFields(update: (fields: BuilderField[]) => BuilderField[]) {
    setBuilder((current) => ({ ...current, fields: update(current.fields) }));
  }

  /** The tab rides in the URL so a reload opens it again. */
  function setView(next: View) {
    setViewState(next);
    if (mode.kind !== "edit") return;
    const url = new URL(window.location.href);
    url.searchParams.delete("schedule");
    url.searchParams.delete("card");
    if (next === "build") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState(window.history.state, "", url);
  }

  /** Desktop shows the selection in the inspector; a phone opens it in a sheet. */
  function open(next: BuilderSelection) {
    setSelection(next);
    if (isMobile) setSheet(next.kind);
    else if (keyboardRef.current) {
      requestAnimationFrame(() => inspectorRef.current?.focus());
    }
  }

  function addField(type: FieldType) {
    if (builder.fields.length >= BUILDER_LIMITS.maxFields) return;
    const field = createBuilderField(
      type,
      new Set(builder.fields.map((existing) => existing.id)),
      { optionLabels: [tForms("answers.yes"), tForms("answers.no")] },
    );
    setFields((fields) => insertField(fields, null, field));
    setView("build");
    open({ kind: "field", id: field.id });
  }

  function updateField(next: BuilderField) {
    setFields((fields) => fields.map((f) => (f.id === next.id ? next : f)));
  }

  function nudge(fieldId: string, delta: -1 | 1) {
    setFields((fields) =>
      moveField(
        fields,
        fields.findIndex((f) => f.id === fieldId),
        delta,
      ),
    );
  }

  function moveTo(fieldId: string, toIndex: number) {
    setFields((fields) => moveFieldTo(fields, fieldId, toIndex));
  }

  function duplicate(field: BuilderField) {
    const label = field.label.trim()
      ? t("copyLabel", { label: field.label.trim() })
      : "";
    const copy = duplicateField(
      field,
      new Set(builder.fields.map((f) => f.id)),
      label,
    );
    setFields((fields) => insertField(fields, field.id, copy));
    setSelection({ kind: "field", id: copy.id });
  }

  function remove(fieldId: string) {
    const index = builder.fields.findIndex((f) => f.id === fieldId);
    const field = builder.fields[index];
    if (!field) return;
    const remaining = builder.fields.filter((f) => f.id !== fieldId);
    const next = remaining[Math.min(index, remaining.length - 1)];
    setFields(() => remaining);
    setSelection(next ? { kind: "field", id: next.id } : { kind: "form" });
    setSheet(null);
    toast(t("fieldDeleted", { label: field.label.trim() || t("untitled") }), {
      duration: UNDO_TOAST_MS,
      // Bottom-right would cover the inspector's delete button the user just pressed.
      position: "bottom-center",
      action: {
        label: t("undo"),
        onClick: () => {
          setFields((fields) => restoreField(fields, field, index));
          setSelection({ kind: "field", id: field.id });
          requestAnimationFrame(() =>
            document
              .querySelector(`[data-field-id="${field.id}"]`)
              ?.scrollIntoView({ block: "nearest" }),
          );
        },
      },
    });
  }

  function toggleCorrective(on: boolean) {
    patch(
      on
        ? withCorrectiveOn(builder)
        : { correctiveAction: CORRECTIVE_ACTION_MODE.OFF },
    );
    if (!isMobile) setSelection({ kind: "corrective" });
  }

  function revealIssues() {
    setShowIssues(true);
    setView("build");
    const firstField = builder.fields.find((field) => issues.byField[field.id]);
    if (formHasIssues) open({ kind: "form" });
    else if (firstField) open({ kind: "field", id: firstField.id });
    else if (issues.correctiveLabels || issues.correctiveEmpty) {
      open({ kind: "corrective" });
    } else if (whatHasIssues) open({ kind: "what" });
    else if (planProblems.when || planProblems.window) open({ kind: "when" });
  }

  const onBack = mode.kind === "create" ? mode.onBack : undefined;
  const backLabel = onBack ? t("backToStart") : t("backToChecks");

  function exit() {
    if (onBack) onBack();
    else router.push(CHECKS_PATH);
  }

  function leave() {
    if (isDirty) setDiscardOpen(true);
    else exit();
  }

  function setPlanDraft(update: (draft: CheckPlan) => CheckPlan) {
    setPlan((current) => ({ ...current, draft: update(current.draft) }));
  }

  function patchSchedule(next: Partial<TaskDraft>) {
    setPlanDraft((current) => ({
      ...current,
      draft: { ...current.draft, ...next },
    }));
  }

  async function createTarget(input: TargetInput): Promise<CreateTargetResult> {
    try {
      const target = await targetMutations.create.mutateAsync(input);
      setCreated((current) => [...current, target]);
      setPlanDraft((current) => ({
        ...current,
        draft: {
          ...current.draft,
          targets: [...current.draft.targets, { targetId: target.id }],
        },
      }));
      return { kind: "created", target };
    } catch (error) {
      if (
        error instanceof ApiRequestError &&
        error.code === API_ERROR_CODE.TARGET_NAME_EXISTS
      ) {
        return { kind: "taken" };
      }
      showApiError(error);
      return { kind: "failed" };
    }
  }

  function removeSchedule() {
    const removedAt = plan.locationId;
    const previous = plan.draft;
    setPlanDraft(() => withoutSchedule(plan));
    toast(tPlan("when.removed"), {
      duration: UNDO_TOAST_MS,
      position: "bottom-center",
      action: {
        label: t("undo"),
        onClick: () =>
          setPlan((current) =>
            current.locationId === removedAt
              ? { ...current, draft: previous }
              : current,
          ),
      },
    });
  }

  /** The active location's plan loads once the held one is clean again. */
  function discardHeldPlan() {
    setPlan((current) => ({ ...current, draft: current.saved }));
  }

  async function save() {
    const { category, appliesTo: savedAppliesTo } = builder;
    if (category === "" || savedAppliesTo === "") return;
    const input = {
      name: builder.name.trim(),
      category,
      appliesTo: savedAppliesTo,
      onDemand: plan.draft.when === "on_demand",
      definition,
      schedules: planSchedules(plan, savedAppliesTo, liveTargetIds),
    };

    setIsSaving(true);
    try {
      const response =
        formId === null || formUpdatedAt === null
          ? await checkSave.mutateAsync({
              locationId: plan.locationId,
              formId: null,
              input,
            })
          : await checkSave.mutateAsync({
              locationId: plan.locationId,
              formId,
              input: {
                ...input,
                base: { updatedAt: formUpdatedAt, schedules: plan.base },
              },
            });

      setFormId(response.form.id);
      setFormUpdatedAt(response.form.updatedAt);
      setPublishedVersion(response.form.latestVersion.version);
      setSaved(builder);
      setPlan(
        loadPlan(plan.locationId, response.form.onDemand, response.schedules),
      );
      setConfirmStop(false);
      setConfirmFields(false);
      toast.success(t("toast.updated"));
      // A new check's page has no id to reload into, so it goes back to the list.
      if (formId === null) router.push(CHECKS_PATH);
    } catch (error) {
      setConfirmStop(false);
      setConfirmFields(false);
      if (error instanceof ApiRequestError) {
        if (error.code === API_ERROR_CODE.FORM_NAME_EXISTS) {
          setNameTaken(true);
          setView("build");
          open({ kind: "form" });
          return;
        }
        if (scheduleIndexOf(error.details) !== null) {
          setShowIssues(true);
          setView("build");
          open({ kind: "when" });
        }
      }
      showApiError(error);
    } finally {
      setIsSaving(false);
    }
  }

  function handlePublish() {
    if (hasIssues) {
      revealIssues();
      return;
    }
    if (plan.extraCount > 0 && plan.draft.when === "scheduled") {
      setExtraCount(plan.extraCount);
      setConfirmExtras(true);
      return;
    }
    publish();
  }

  function publish() {
    const ask = saveConfirmation({
      published: publishedVersion !== null,
      fieldsChanged: definitionChanged,
      stoppingCount,
    });
    setStopCount(stoppingCount);
    if (ask === "fields") setConfirmFields(true);
    else if (ask === "stops") setConfirmStop(true);
    else void save();
  }

  const count = builder.fields.length;
  const canAdd = count < BUILDER_LIMITS.maxFields;
  const nearLimit = count >= NEAR_FIELD_LIMIT;
  // Blocked too while a clean plan waits for the new location's schedules to load.
  const canSubmit =
    (isDirty || publishedVersion === null) && plan.locationId === locationId;
  const fieldCountText = t("fieldCountOf", {
    count,
    max: BUILDER_LIMITS.maxFields,
  });

  const formDetails = (
    <FormSettingsFields
      idPrefix={ID_PREFIX}
      state={builder}
      issues={shownIssues}
      nameTaken={nameTaken}
      autoFocusName={startsBlank}
      onPatch={patch}
    />
  );

  const correctiveEditor = (inSheet: boolean) => (
    <CorrectiveEditor
      idPrefix={ID_PREFIX}
      category={builder.category}
      corrective={builder.corrective}
      mode={builder.correctiveAction}
      blankAnswers={shownIssues?.correctiveLabels}
      empty={Boolean(shownIssues?.correctiveEmpty)}
      inSheet={inSheet}
      canTurnOn={rules.length > 0}
      onChange={(corrective) => patch({ corrective })}
      onModeChange={(mode) =>
        toggleCorrective(mode !== CORRECTIVE_ACTION_MODE.OFF)
      }
    />
  );

  const published = publishedVersion !== null;
  const formCard = (
    <FormCard
      name={builder.name}
      category={builder.category}
      selected={selection.kind === "form"}
      hasIssues={Boolean(shownIssues) && formHasIssues}
      compact={isMobile}
      onSelect={() => open({ kind: "form" })}
    >
      {locationName === null ? null : (
        <LocationStrip
          locationName={locationName}
          elsewhere={hasSchedulesElsewhere(plan, scheduleCountEverywhere)}
          compact={isMobile}
        />
      )}
      <WhatRow
        appliesTo={builder.appliesTo}
        plan={plan.draft}
        itemNames={itemNames}
        published={published}
        selected={selection.kind === "what"}
        hasIssues={showIssues && whatHasIssues}
        compact={isMobile}
        onSelect={() => open({ kind: "what" })}
      />
      <WhenRow
        plan={plan.draft}
        itemCount={itemCount}
        needsWhen={planProblems.when === "undecided"}
        locationName={locationName}
        selected={selection.kind === "when"}
        hasIssues={
          showIssues && Boolean(planProblems.when || planProblems.window)
        }
        compact={isMobile}
        onSelect={() => open({ kind: "when" })}
      />
    </FormCard>
  );

  const correctiveStep = (
    <>
      <StepDivider label={t("corrective.divider")} />
      <CorrectiveCard
        on={hasCorrective}
        corrective={builder.corrective}
        rules={rules}
        selected={selection.kind === "corrective"}
        hasIssues={Boolean(
          shownIssues?.correctiveLabels || shownIssues?.correctiveEmpty,
        )}
        compact={isMobile}
        onSelect={() => open({ kind: "corrective" })}
      />
    </>
  );

  const heldNotice =
    heldFor === null ? null : (
      <Alert>
        <MapPinIcon />
        <AlertDescription className="flex flex-col items-start gap-3">
          {tPlan("held", { location: heldFor, current: location.name })}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={discardHeldPlan}
          >
            {tPlan("discardHeld")}
          </Button>
        </AlertDescription>
      </Alert>
    );
  const panelLayout = isMobile ? "mobile" : "desktop";

  const whatPanel = heldNotice ?? (
    <WhatPanel
      idPrefix={ID_PREFIX}
      appliesTo={builder.appliesTo}
      plan={plan.draft}
      targets={liveTargets}
      fields={measurementFields}
      issues={shownPlanProblems}
      locationName={locationName}
      layout={panelLayout}
      onAppliesToChange={(appliesTo) => patch({ appliesTo })}
      onItemsChange={(ids) =>
        patchSchedule({ targets: applyTargetSelection(ids) })
      }
      onCreateTarget={createTarget}
    />
  );

  const whenPanel = heldNotice ?? (
    <WhenPanel
      idPrefix={ID_PREFIX}
      plan={plan.draft}
      itemCount={itemCount}
      issues={shownPlanProblems}
      published={published}
      locationName={locationName}
      layout={panelLayout}
      onWhenChange={(when) => setPlanDraft((current) => ({ ...current, when }))}
      onDraftChange={patchSchedule}
      onRemove={removeSchedule}
    />
  );

  const viewToggle = (
    <ToggleGroup
      aria-label={t("modeLabel")}
      value={[view]}
      onValueChange={(next) => {
        const value = next[0];
        if (value === "build" || value === "preview") setView(value);
      }}
      spacing={0}
      className="rounded-lg bg-muted p-[3px] max-md:w-full"
    >
      {(["build", "preview"] as const).map((value) => {
        const Icon = VIEW_ICONS[value];
        return (
          <ToggleGroupItem
            key={value}
            value={value}
            className="h-8 gap-1.5 rounded-md! px-3 text-foreground/70 hover:bg-transparent aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm max-md:h-11 max-md:flex-1"
          >
            <Icon aria-hidden />
            {t(VIEW_LABEL_KEYS[value])}
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  );

  const submitButton = (
    <Button
      type="button"
      className="max-md:h-11 max-md:flex-1"
      disabled={!canSubmit}
      isLoading={isSaving && !confirmFields && !confirmStop}
      onClick={handlePublish}
      data-testid="form-builder-submit"
    >
      <SaveIcon data-icon="inline-start" />
      {t("save")}
    </Button>
  );

  const issuesButton =
    hasIssues && (showIssues || count > 0) ? (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
        onClick={revealIssues}
      >
        <CircleAlertIcon data-icon="inline-start" />
        {t("issues", { count: issueCount })}
      </Button>
    ) : null;

  const dialogs = (
    <>
      <ResponsiveAlertDialog
        open={confirmFields}
        onOpenChange={(next) => {
          if (!next && !isSaving) setConfirmFields(false);
        }}
        title={tPublish("title")}
        description={
          stopCount > 0
            ? `${tPublish("description")} ${tPublish("stopsSchedules", { count: stopCount })}`
            : tPublish("description")
        }
        cancelLabel={tPublish("cancel")}
        confirmLabel={tPublish("confirm")}
        confirmIcon={<SaveIcon data-icon="inline-start" />}
        confirmVariant="default"
        isLoading={isSaving}
        cancelDisabled={isSaving}
        onConfirm={() => void save()}
      />
      <ResponsiveAlertDialog
        open={confirmExtras}
        onOpenChange={setConfirmExtras}
        title={tPlan("stopExtras.title")}
        description={tPlan("stopExtras.description", {
          count: extraCount,
          location: location.name,
        })}
        cancelLabel={tPlan("stopExtras.cancel")}
        confirmLabel={tPlan("stopExtras.confirm")}
        confirmIcon={<SaveIcon data-icon="inline-start" />}
        onConfirm={() => {
          setConfirmExtras(false);
          publish();
        }}
      />
      <ResponsiveAlertDialog
        open={confirmStop}
        onOpenChange={(next) => {
          if (!next && !isSaving) setConfirmStop(false);
        }}
        title={t("stopSchedules.title")}
        description={t("stopSchedules.description", { count: stopCount })}
        cancelLabel={t("stopSchedules.cancel")}
        confirmLabel={t("stopSchedules.confirm")}
        confirmIcon={<SaveIcon data-icon="inline-start" />}
        isLoading={isSaving}
        cancelDisabled={isSaving}
        onConfirm={() => void save()}
      />
      <ResponsiveAlertDialog
        open={discardOpen}
        onOpenChange={setDiscardOpen}
        title={t("discardTitle")}
        description={t("discardDescription")}
        cancelLabel={t("discardCancel")}
        confirmLabel={t("discardConfirm")}
        confirmIcon={<Trash2Icon data-icon="inline-start" />}
        onConfirm={() => {
          setDiscardOpen(false);
          exit();
        }}
      />
    </>
  );

  const closeSheet = (next: boolean) => {
    if (!next) setSheet(null);
  };

  // Edits apply as they are made, so the sheet's only exit is Done, never a cancel.
  const doneButton = (
    <Button
      type="button"
      className="h-11 w-full"
      onClick={() => setSheet(null)}
    >
      {t("done")}
    </Button>
  );

  if (isMobile) {
    return (
      <BuilderDnd fields={builder.fields} onMove={moveTo}>
        <div className="flex flex-1 flex-col gap-4">
          <MobileHeaderTitle>
            {builder.name.trim() || t("untitledForm")}
          </MobileHeaderTitle>

          <div className="flex items-center justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ml-2 h-11"
              onClick={leave}
            >
              <ArrowLeftIcon data-icon="inline-start" />
              {backLabel}
            </Button>
            {issuesButton}
          </div>
          {viewToggle}

          {view === "preview" ? (
            <FormPreview
              definition={definition}
              formName={builder.name.trim()}
            />
          ) : (
            <>
              {formCard}
              <div className="flex items-baseline justify-between px-0.5 pt-1">
                <h2 className="text-sm font-medium">{t("fieldsLabel")}</h2>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {nearLimit
                    ? fieldCountText
                    : count > 1
                      ? t("reorderHint")
                      : null}
                </span>
              </div>
              {count > 0 ? (
                <MobileFieldList
                  fields={builder.fields}
                  issues={shownIssues}
                  onOpen={(id) => open({ kind: "field", id })}
                />
              ) : (
                <p
                  className={
                    shownIssues?.fields
                      ? "rounded-xl border border-dashed border-destructive px-4 py-6 text-center text-sm text-destructive"
                      : "rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground"
                  }
                >
                  {shownIssues?.fields
                    ? t("errors.noFields")
                    : t("emptyCanvasMobile")}
                </p>
              )}
              {correctiveStep}
            </>
          )}

          <div className="sticky bottom-0 -mx-4 mt-auto flex gap-2 border-t bg-background px-4 pt-3 pb-4">
            {view === "build" ? (
              <Button
                type="button"
                variant="outline"
                className="h-11 flex-1"
                disabled={!canAdd}
                onClick={() => setSheet("add")}
              >
                <PlusIcon data-icon="inline-start" />
                {t("addField")}
              </Button>
            ) : null}
            {submitButton}
          </div>

          <ResponsiveFormDialog
            open={sheet === "add"}
            onOpenChange={closeSheet}
            title={t("addFieldTitle")}
            closeLabel={t("close")}
          >
            <FieldTypeList canAdd={canAdd} onAdd={addField} />
          </ResponsiveFormDialog>

          <ResponsiveFormSheet
            open={sheet === "field" && selected !== null}
            onOpenChange={closeSheet}
            title={selected ? tForms(`fieldTypes.${selected.type}`) : ""}
            closeLabel={t("close")}
            footer={
              selected ? (
                <div className="flex w-full flex-col gap-2">
                  <div className="flex w-full items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-lg"
                      aria-label={t("moveUp", {
                        label: selected.label || t("untitled"),
                      })}
                      disabled={selectedIndex === 0}
                      onClick={() => nudge(selected.id, -1)}
                    >
                      <ArrowUpIcon />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-lg"
                      aria-label={t("moveDown", {
                        label: selected.label || t("untitled"),
                      })}
                      disabled={selectedIndex === count - 1}
                      onClick={() => nudge(selected.id, 1)}
                    >
                      <ArrowDownIcon />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-10 flex-1"
                      onClick={() => duplicate(selected)}
                    >
                      <CopyIcon data-icon="inline-start" />
                      {t("duplicate")}
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      className="h-10 flex-1"
                      onClick={() => remove(selected.id)}
                    >
                      <Trash2Icon data-icon="inline-start" />
                      {t("deleteField")}
                    </Button>
                  </div>
                  {doneButton}
                </div>
              ) : null
            }
          >
            {selected ? (
              <FieldSettings
                idPrefix={ID_PREFIX}
                field={selected}
                issues={shownIssues?.byField[selected.id]}
                onChange={updateField}
                parameterLocked={selectedParameterLocked}
              />
            ) : null}
          </ResponsiveFormSheet>

          <ResponsiveFormSheet
            open={sheet === "form"}
            onOpenChange={closeSheet}
            title={t("formDetails")}
            closeLabel={t("close")}
            footer={doneButton}
          >
            {formDetails}
          </ResponsiveFormSheet>

          <ResponsiveFormSheet
            open={sheet === "corrective"}
            onOpenChange={closeSheet}
            title={t("corrective.heading")}
            closeLabel={t("close")}
            footer={doneButton}
          >
            {correctiveEditor(true)}
          </ResponsiveFormSheet>

          <ResponsiveFormSheet
            open={sheet === "what"}
            onOpenChange={closeSheet}
            title={tPlan("what.title")}
            closeLabel={t("close")}
            footer={doneButton}
          >
            {whatPanel}
          </ResponsiveFormSheet>

          <ResponsiveFormSheet
            open={sheet === "when"}
            onOpenChange={closeSheet}
            title={tPlan("when.title")}
            closeLabel={t("close")}
            footer={doneButton}
          >
            {whenPanel}
          </ResponsiveFormSheet>

          {dialogs}
        </div>
      </BuilderDnd>
    );
  }

  return (
    <BuilderDnd fields={builder.fields} onMove={moveTo}>
      <div className="flex flex-col gap-6">
        <header className="sticky top-0 z-20 -mx-4 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 border-b bg-background/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <Button type="button" variant="ghost" size="sm" onClick={leave}>
              <ArrowLeftIcon data-icon="inline-start" />
              {backLabel}
            </Button>
          </div>
          {viewToggle}
          <div className="flex items-center justify-end gap-2">
            {issuesButton}
            {submitButton}
          </div>
        </header>

        {view === "preview" ? (
          <div className="@container rounded-xl bg-muted px-4 py-8">
            <FormPreview
              definition={definition}
              formName={builder.name.trim()}
            />
          </div>
        ) : (
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,3fr)_minmax(24rem,2fr)]">
            <section
              aria-label={t("fieldsLabel")}
              className="flex min-w-0 flex-col gap-4 rounded-xl bg-muted p-4 sm:p-6"
            >
              {formCard}

              {builder.fields.map((field, index) => (
                <FieldCard
                  key={field.id}
                  field={field}
                  index={index}
                  selected={field.id === selected?.id}
                  issues={shownIssues?.byField[field.id]}
                  onSelect={() => open({ kind: "field", id: field.id })}
                />
              ))}

              <AddFieldMenu canAdd={canAdd} count={count} onAdd={addField} />

              {shownIssues?.fields === "empty" ? (
                <p className="flex items-center gap-1.5 text-sm text-destructive">
                  <CircleAlertIcon className="size-4" aria-hidden />
                  {t("errors.noFields")}
                </p>
              ) : null}

              {correctiveStep}
            </section>

            <aside
              ref={inspectorRef}
              tabIndex={-1}
              aria-label={t("inspectorLabel")}
              className="sticky top-20 max-h-[calc(100dvh-7rem)] overflow-y-auto rounded-xl bg-card shadow-xs ring-1 ring-foreground/10 outline-none"
            >
              <BuilderInspector
                idPrefix={ID_PREFIX}
                selection={selection}
                field={selected}
                index={selectedIndex}
                count={count}
                issues={shownIssues?.byField[selected?.id ?? ""]}
                onChange={updateField}
                parameterLocked={selectedParameterLocked}
                onMove={(delta) => selected && nudge(selected.id, delta)}
                onDuplicate={() => selected && duplicate(selected)}
                onRemove={() => selected && remove(selected.id)}
                formDetails={formDetails}
                corrective={correctiveEditor(false)}
                what={whatPanel}
                when={whenPanel}
              />
            </aside>
          </div>
        )}

        {dialogs}
      </div>
    </BuilderDnd>
  );
}

function StepDivider({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 px-1 pt-1">
      <span className="h-px flex-1 bg-foreground/15" aria-hidden />
      <span className="text-xs font-medium text-foreground/70">{label}</span>
      <span className="h-px flex-1 bg-foreground/15" aria-hidden />
    </div>
  );
}

function scheduleIndexOf(details: unknown): number | null {
  if (details === null || typeof details !== "object") return null;
  const index = (details as { scheduleIndex?: unknown }).scheduleIndex;
  return typeof index === "number" ? index : null;
}
