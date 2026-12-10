"use client";

import {
  API_ERROR_CODE,
  CORRECTIVE_ACTION_MODE,
  getMeasurementFields,
  targetDisplayName,
  type FieldType,
  type FormResponse,
  type ScheduleFieldsInput,
  type TargetResponse,
  type TaskTemplateResponse,
} from "@haccp/shared";
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowUpIcon,
  CalendarClockIcon,
  CircleAlertIcon,
  CopyIcon,
  EyeIcon,
  PencilIcon,
  PlusIcon,
  SaveIcon,
  SendIcon,
  Trash2Icon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { MobileHeaderTitle } from "@/components/layout/shell-slots";
import { Button } from "@/components/ui/button";
import { ResponsiveAlertDialog } from "@/components/ui/responsive-alert-dialog";
import { ResponsiveFormDialog } from "@/components/ui/responsive-form-dialog";
import { ResponsiveFormSheet } from "@/components/ui/responsive-form-sheet";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useIsMobile } from "@/hooks/use-mobile";
import { useRouter } from "@/i18n/navigation";
import { ApiRequestError } from "@/lib/api-utils";
import { useApiErrorToast } from "@/lib/api/use-api-error-toast";
import { CheckSchedule } from "@/features/checks/components/check-schedule";
import { useCheckSave } from "@/features/checks/hooks/use-check-save";
import { CHECKS_PATH, type CheckTab } from "@/features/checks/lib/paths";
import {
  loadSchedules,
  sameScheduleDrafts,
  scheduleHasIssue,
  toScheduleInput,
  type ScheduleDraft,
  type ScheduleState,
} from "@/features/checks/lib/schedule-drafts";
import { useTargetsQuery } from "@/features/targets/hooks/use-targets-query";
import { TaskBuilder } from "@/features/task-templates/components/builder/task-builder";
import { useTaskTemplatesQuery } from "@/features/task-templates/hooks/use-task-templates-query";
import {
  draftFromSchedule,
  emptyDraft,
  type TaskDraft,
} from "@/features/task-templates/lib/task-draft";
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
import { PublishDialog, type PublishStep } from "./publish-dialog";

const ID_PREFIX = "form-builder";
// The count only earns header space once the limit is close enough to matter.
const NEAR_FIELD_LIMIT = BUILDER_LIMITS.maxFields - 10;
const UNDO_TOAST_MS = 10_000;

export type FormBuilderMode =
  | { kind: "create"; initial: BuilderState; onBack?: () => void }
  | { kind: "edit"; form: FormResponse };

type View = CheckTab;
type Sheet = BuilderSelection["kind"] | "add";
type Editing = {
  kind: "new" | "edit" | "duplicate";
  /** The schedule being changed; null adds one. */
  key: string | null;
  initial: TaskDraft;
};

function initialState(mode: FormBuilderMode, separator: string): BuilderState {
  if (mode.kind === "create") return mode.initial;
  return toBuilderState(
    {
      name: mode.form.name,
      category: mode.form.category,
      appliesTo: mode.form.appliesTo,
      onDemand: mode.form.onDemand,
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
  /** Opens straight into this schedule's editor, as the day plan links to it. */
  initialEditScheduleId?: string;
};

const VIEW_ICONS = {
  build: PencilIcon,
  schedule: CalendarClockIcon,
  preview: EyeIcon,
} as const;

const VIEW_LABEL_KEYS = {
  build: "modeBuild",
  schedule: "modeSchedule",
  preview: "modePreview",
} as const;

export function FormBuilder({
  mode,
  initialView = "build",
  initialSchedules,
  initialTargets,
  initialLocationId,
  initialEditScheduleId,
}: FormBuilderProps) {
  const t = useTranslations("FormsPage.builder");
  const tForms = useTranslations("Forms");
  const locale = useLocale();
  const router = useRouter();
  const isMobile = useIsMobile();
  const showApiError = useApiErrorToast();
  const seed = useCorrectiveSeed();
  const checkSave = useCheckSave();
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
  const [schedules, setSchedules] = useState<ScheduleState>(() =>
    loadSchedules(
      initialLocationId ?? locationId,
      mode.kind === "edit"
        ? (initialSchedules ?? []).filter(
            (item) => item.formId === mode.form.id,
          )
        : [],
    ),
  );
  const [editing, setEditing] = useState<Editing | null>(() => {
    const schedule = schedules.draft.find(
      (item) => item.key === initialEditScheduleId,
    );
    return schedule
      ? {
          kind: "edit",
          key: schedule.key,
          initial: draftFromSchedule(schedule),
        }
      : null;
  });
  const [scheduleErrorKey, setScheduleErrorKey] = useState<string | null>(null);
  const [confirmStop, setConfirmStop] = useState(false);
  // Kept once the dialog opens: saving zeroes the live count while the dialog is still closing.
  const [stopCount, setStopCount] = useState(0);
  // A blank form opens on its details with the cursor in the name; anything else on its first field.
  const [startsBlank] = useState(() => saved.fields.length === 0);
  const [selection, setSelection] = useState<BuilderSelection>(() =>
    saved.fields[0]
      ? { kind: "field", id: saved.fields[0].id }
      : { kind: "form" },
  );
  const [sheet, setSheet] = useState<Sheet | null>(startsBlank ? "form" : null);
  const [view, setViewState] = useState<View>(initialView);
  const [showIssues, setShowIssues] = useState(false);
  const [nameTaken, setNameTaken] = useState(false);
  const [publishStep, setPublishStep] = useState<PublishStep | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);

  const schedulesDirty = !sameScheduleDrafts(schedules.draft, schedules.saved);
  // Another location's draft schedules stay until saved or discarded; clean ones follow the location.
  if (
    schedules.locationId !== locationId &&
    !schedulesDirty &&
    schedulesQuery.data
  ) {
    setSchedules(
      loadSchedules(
        locationId,
        schedulesQuery.data.filter((item) => item.formId === formId),
      ),
    );
  }
  const heldFor =
    schedules.locationId === locationId
      ? null
      : (locations.find((item) => item.id === schedules.locationId)?.name ??
        "");
  const appliesTo = builder.appliesTo === "" ? null : builder.appliesTo;
  const scheduleIssueKeys = new Set(
    builder.onDemand
      ? []
      : schedules.draft
          .filter(
            (schedule) =>
              schedule.key === scheduleErrorKey ||
              scheduleHasIssue(schedule, appliesTo),
          )
          .map((schedule) => schedule.key),
  );
  const targetNames = useMemo(() => {
    const list = targets ?? [];
    const byId = new Map(list.map((target) => [target.id, target]));
    return new Map(
      list.map((target) => [
        target.id,
        targetDisplayName(
          target,
          target.parentId ? byId.get(target.parentId)?.name : null,
        ),
      ]),
    );
  }, [targets]);

  const issues = validateBuilder(builder);
  const hasIssues = hasBuilderIssues(issues) || scheduleIssueKeys.size > 0;
  const shownIssues = showIssues ? issues : null;
  const formHasIssues = Boolean(
    issues.name || issues.category || issues.appliesTo,
  );
  const issueCount =
    Object.keys(issues.byField).length +
    (formHasIssues ? 1 : 0) +
    (issues.fields ? 1 : 0) +
    (issues.correctiveLabels ? 1 : 0) +
    scheduleIssueKeys.size;
  const isDirty = !sameBuilderState(builder, saved) || schedulesDirty;
  const definition = useMemo(() => toDefinition(builder), [builder]);
  const savedDefinition = useMemo(() => toDefinition(saved), [saved]);
  const definitionChanged =
    publishedVersion === null || !sameDefinition(definition, savedDefinition);
  const rules = useMemo(() => failRules(builder.fields), [builder.fields]);
  const hasCorrective = correctiveOn(builder);
  const scheduleCountEverywhere =
    forms?.find((form) => form.id === formId)?.templateCount ?? 0;
  const elsewhereCount = Math.max(
    0,
    scheduleCountEverywhere - schedules.saved.length,
  );
  const stoppingCount =
    builder.onDemand && !saved.onDemand ? scheduleCountEverywhere : 0;

  const selectedIndex =
    selection.kind === "field"
      ? builder.fields.findIndex((f) => f.id === selection.id)
      : -1;
  const selected = selectedIndex === -1 ? null : builder.fields[selectedIndex]!;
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
    if (next === "build") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState(window.history.state, "", url);
  }

  /** Desktop shows the selection in the inspector; a phone opens it in a sheet. */
  function open(next: BuilderSelection) {
    setSelection(next);
    if (isMobile) setSheet(next.kind);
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
    patch({
      correctiveAction: on
        ? CORRECTIVE_ACTION_MODE.REQUIRED_ON_FAIL
        : CORRECTIVE_ACTION_MODE.OFF,
    });
    if (!isMobile) setSelection({ kind: "corrective" });
  }

  function revealIssues() {
    setShowIssues(true);
    if (!hasBuilderIssues(issues) && scheduleIssueKeys.size > 0) {
      setView("schedule");
      return;
    }
    setView("build");
    const firstField = builder.fields.find((field) => issues.byField[field.id]);
    if (formHasIssues) open({ kind: "form" });
    else if (firstField) open({ kind: "field", id: firstField.id });
    else if (issues.correctiveLabels) open({ kind: "corrective" });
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

  function setScheduleDrafts(
    update: (drafts: ScheduleDraft[]) => ScheduleDraft[],
  ) {
    setSchedules((current) => ({ ...current, draft: update(current.draft) }));
  }

  function openEditor(next: Editing) {
    setEditing(next);
    window.scrollTo({ top: 0 });
  }

  function closeEditor() {
    setEditing(null);
    setView("schedule");
    window.scrollTo({ top: 0 });
  }

  function editSchedule(key: string, kind: "edit" | "duplicate") {
    const schedule = schedules.draft.find((item) => item.key === key);
    if (!schedule) return;
    openEditor({
      kind,
      key: kind === "edit" ? key : null,
      initial: draftFromSchedule(schedule),
    });
  }

  function applySchedule(fields: ScheduleFieldsInput) {
    const key = editing?.key ?? null;
    if (key === null) {
      setScheduleDrafts((drafts) => [
        ...drafts,
        { ...fields, key: crypto.randomUUID() },
      ]);
    } else {
      setScheduleDrafts((drafts) =>
        drafts.map((item) =>
          item.key === key ? { ...item, ...fields } : item,
        ),
      );
      if (key === scheduleErrorKey) setScheduleErrorKey(null);
    }
    closeEditor();
  }

  function deleteSchedule(key: string) {
    const index = schedules.draft.findIndex((item) => item.key === key);
    const schedule = schedules.draft[index];
    if (!schedule) return;
    setScheduleDrafts((drafts) => drafts.filter((item) => item.key !== key));
    toast(t("scheduleRemoved"), {
      duration: UNDO_TOAST_MS,
      position: "bottom-center",
      action: {
        label: t("undo"),
        onClick: () =>
          setScheduleDrafts((drafts) => [
            ...drafts.slice(0, index),
            schedule,
            ...drafts.slice(index),
          ]),
      },
    });
  }

  function discardHeldSchedules() {
    setSchedules(
      loadSchedules(
        locationId,
        (schedulesQuery.data ?? []).filter((item) => item.formId === formId),
      ),
    );
  }

  async function save() {
    const { category, appliesTo: savedAppliesTo } = builder;
    if (category === "" || savedAppliesTo === "") return;
    const sent = builder.onDemand ? [] : schedules.draft;
    const input = {
      name: builder.name.trim(),
      category,
      appliesTo: savedAppliesTo,
      onDemand: builder.onDemand,
      definition,
      schedules: sent.map((schedule) =>
        toScheduleInput(schedule, savedAppliesTo),
      ),
    };

    setIsSaving(true);
    try {
      const response =
        formId === null || formUpdatedAt === null
          ? await checkSave.mutateAsync({
              locationId: schedules.locationId,
              formId: null,
              input,
            })
          : await checkSave.mutateAsync({
              locationId: schedules.locationId,
              formId,
              input: {
                ...input,
                base: { updatedAt: formUpdatedAt, schedules: schedules.base },
              },
            });

      const version = response.form.latestVersion.version;
      setFormId(response.form.id);
      setFormUpdatedAt(response.form.updatedAt);
      setSaved(builder);
      setSchedules(loadSchedules(schedules.locationId, response.schedules));
      setScheduleErrorKey(null);
      setConfirmStop(false);
      if (version === publishedVersion) {
        setPublishStep(null);
        toast.success(t("toast.updated"));
      } else {
        setPublishedVersion(version);
        setPublishStep({ kind: "done", version });
      }
    } catch (error) {
      setPublishStep(null);
      setConfirmStop(false);
      if (error instanceof ApiRequestError) {
        if (error.code === API_ERROR_CODE.FORM_NAME_EXISTS) {
          setNameTaken(true);
          setView("build");
          open({ kind: "form" });
          return;
        }
        const index = scheduleIndexOf(error.details);
        const key = index === null ? undefined : sent[index]?.key;
        if (key) {
          setScheduleErrorKey(key);
          setView("schedule");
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
    if (definitionChanged) {
      setPublishStep({
        kind: "confirm",
        nextVersion: (publishedVersion ?? 0) + 1,
      });
    } else if (stoppingCount > 0) {
      setStopCount(stoppingCount);
      setConfirmStop(true);
    } else {
      void save();
    }
  }

  const count = builder.fields.length;
  const canAdd = count < BUILDER_LIMITS.maxFields;
  const nearLimit = count >= NEAR_FIELD_LIMIT;
  const canSubmit = (isDirty || publishedVersion === null) && !heldFor;
  const submitLabel = definitionChanged ? t("publish") : t("save");
  const SubmitIcon = definitionChanged ? SendIcon : SaveIcon;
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
      inSheet={inSheet}
      onChange={(corrective) => patch({ corrective })}
      onModeChange={(correctiveAction) => patch({ correctiveAction })}
    />
  );

  const formCard = (
    <FormCard
      name={builder.name}
      category={builder.category}
      appliesTo={builder.appliesTo}
      selected={selection.kind === "form"}
      hasIssues={Boolean(shownIssues) && formHasIssues}
      compact={isMobile}
      onSelect={() => open({ kind: "form" })}
    />
  );

  const correctiveStep = (
    <>
      <div className="flex items-center gap-3 px-1 pt-1">
        <span className="h-px flex-1 bg-foreground/15" aria-hidden />
        <span className="text-xs font-medium text-muted-foreground">
          {t("corrective.divider")}
        </span>
        <span className="h-px flex-1 bg-foreground/15" aria-hidden />
      </div>
      <CorrectiveCard
        on={hasCorrective}
        corrective={builder.corrective}
        rules={rules}
        selected={selection.kind === "corrective"}
        hasIssues={Boolean(shownIssues?.correctiveLabels)}
        compact={isMobile}
        onSelect={() => open({ kind: "corrective" })}
        onToggle={toggleCorrective}
      />
    </>
  );

  const viewToggle = (
    <ToggleGroup
      aria-label={t("modeLabel")}
      value={[view]}
      onValueChange={(next) => {
        const value = next[0];
        if (value === "build" || value === "schedule" || value === "preview")
          setView(value);
      }}
      spacing={0}
      className="rounded-lg bg-muted p-[3px] max-md:w-full"
    >
      {(["build", "schedule", "preview"] as const).map((value) => {
        const Icon = VIEW_ICONS[value];
        return (
          <ToggleGroupItem
            key={value}
            value={value}
            className="h-8 gap-1.5 rounded-md! px-3 text-muted-foreground hover:bg-transparent aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm max-md:h-10 max-md:flex-1"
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
      isLoading={isSaving && publishStep === null}
      onClick={handlePublish}
      data-testid="form-builder-submit"
    >
      <SubmitIcon data-icon="inline-start" />
      {submitLabel}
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
      <PublishDialog
        step={publishStep}
        summary={{
          formName: builder.name.trim(),
          fieldCount: count,
          appliesToLabel: builder.appliesTo
            ? tForms(`appliesTo.${builder.appliesTo}`)
            : "",
          rules,
          hasCorrective,
          stoppingCount,
        }}
        isPublishing={isSaving}
        needsSchedule={
          !builder.onDemand && elsewhereCount + schedules.saved.length === 0
        }
        onCancel={() => {
          if (publishStep?.kind === "done") router.push(CHECKS_PATH);
          setPublishStep(null);
        }}
        onConfirm={() => void save()}
        onSchedule={() => {
          setPublishStep(null);
          setView("schedule");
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

  const schedulePanel = (
    <CheckSchedule
      appliesTo={appliesTo}
      onDemand={builder.onDemand}
      schedules={schedules.draft}
      locationName={location.name}
      elsewhereCount={elsewhereCount}
      stoppingCount={stoppingCount}
      issueKeys={showIssues ? scheduleIssueKeys : new Set()}
      targetNames={targetNames}
      heldFor={heldFor}
      onDiscardHeld={discardHeldSchedules}
      onModeChange={(onDemand) => patch({ onDemand })}
      onAdd={() =>
        openEditor({ kind: "new", key: null, initial: emptyDraft() })
      }
      onEdit={(key) => editSchedule(key, "edit")}
      onDuplicate={(key) => editSchedule(key, "duplicate")}
      onDelete={deleteSchedule}
    />
  );

  if (editing) {
    return (
      <div className="mx-auto w-full max-w-6xl pt-4 md:pt-6">
        <TaskBuilder
          kind={editing.kind}
          initial={editing.initial}
          check={{
            name: builder.name,
            category: builder.category,
            appliesTo,
            definition,
          }}
          initialTargets={initialTargets}
          initialLocationId={initialLocationId}
          onApply={applySchedule}
          onClose={closeEditor}
        />
      </div>
    );
  }

  const closeSheet = (next: boolean) => {
    if (!next) setSheet(null);
  };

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
              className="-ml-2"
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
          ) : view === "schedule" ? (
            schedulePanel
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
            closeLabel={t("done")}
            footer={
              selected ? (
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
            closeLabel={t("done")}
          >
            {formDetails}
          </ResponsiveFormSheet>

          <ResponsiveFormSheet
            open={sheet === "corrective"}
            onOpenChange={closeSheet}
            title={t("corrective.heading")}
            closeLabel={t("done")}
          >
            {correctiveEditor(true)}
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

        {view === "schedule" ? (
          schedulePanel
        ) : view === "preview" ? (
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
              aria-label={t("inspectorLabel")}
              className="sticky top-20 max-h-[calc(100dvh-7rem)] overflow-y-auto rounded-xl bg-card shadow-xs ring-1 ring-foreground/10"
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
              />
            </aside>
          </div>
        )}

        {dialogs}
      </div>
    </BuilderDnd>
  );
}

function scheduleIndexOf(details: unknown): number | null {
  if (details === null || typeof details !== "object") return null;
  const index = (details as { scheduleIndex?: unknown }).scheduleIndex;
  return typeof index === "number" ? index : null;
}
