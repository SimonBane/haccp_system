"use client";

import {
  CalendarPlusIcon,
  CalendarX2Icon,
  CheckIcon,
  CircleCheckIcon,
  LockIcon,
  SendIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { CHECKS_PATH } from "@/features/checks/lib/paths";
import { Link } from "@/i18n/navigation";
import type { FailRule } from "../../lib/form-builder";
import { FailRulesSummary } from "./field-palette";

export type PublishStep =
  { kind: "confirm"; nextVersion: number } | { kind: "done"; version: number };

export type PublishSummary = {
  formName: string;
  fieldCount: number;
  appliesToLabel: string;
  rules: FailRule[];
  hasCorrective: boolean;
  /** Saved schedules everywhere that stop because the check goes on-demand. */
  stoppingCount: number;
};

type Props = {
  step: PublishStep | null;
  summary: PublishSummary;
  isPublishing: boolean;
  /** Nothing puts the check on Today yet: no schedule anywhere and not logged when needed. */
  needsSchedule: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  onSchedule: () => void;
};

export function PublishDialog({
  step,
  summary,
  isPublishing,
  needsSchedule,
  onCancel,
  onConfirm,
  onSchedule,
}: Props) {
  const t = useTranslations("FormsPage.publish");

  return (
    <AlertDialog
      open={step !== null}
      onOpenChange={(open) => {
        if (!open && !isPublishing) onCancel();
      }}
    >
      <AlertDialogContent className="sm:max-w-lg">
        {step?.kind === "done" ? (
          <>
            <AlertDialogHeader>
              <AlertDialogMedia className="bg-success text-success-foreground">
                <CircleCheckIcon />
              </AlertDialogMedia>
              <AlertDialogTitle>
                {t("doneTitle", { name: summary.formName })}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {t(needsSchedule ? "doneNeedsSchedule" : "doneDescription", {
                  version: step.version,
                })}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <Button
                variant={needsSchedule ? "outline" : "default"}
                render={<Link href={CHECKS_PATH} />}
                nativeButton={false}
              >
                {t("backToChecks")}
              </Button>
              {needsSchedule ? (
                <Button type="button" onClick={onSchedule}>
                  <CalendarPlusIcon data-icon="inline-start" />
                  {t("setSchedule")}
                </Button>
              ) : null}
            </AlertDialogFooter>
          </>
        ) : step?.kind === "confirm" ? (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {t("title", { version: step.nextVersion })}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {step.nextVersion === 1
                  ? t("createDescription", { name: summary.formName })
                  : t("description")}
              </AlertDialogDescription>
            </AlertDialogHeader>

            <dl className="divide-y rounded-lg bg-muted px-4 text-sm">
              {[
                [t("summaryFields"), String(summary.fieldCount)],
                [t("summaryAppliesTo"), summary.appliesToLabel],
                [
                  t("summaryOnFail"),
                  summary.hasCorrective ? t("onFailRequired") : t("onFailOff"),
                ],
              ].map(([term, value]) => (
                <div key={term} className="flex justify-between gap-4 py-2.5">
                  <dt className="text-muted-foreground">{term}</dt>
                  <dd className="text-right tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>

            <FailRulesSummary rules={summary.rules} />

            <p className="flex items-center gap-2 text-sm">
              <CheckIcon className="size-4 text-success" aria-hidden />
              {t("noIssues")}
            </p>
            {summary.stoppingCount > 0 ? (
              <p className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2.5 text-sm">
                <CalendarX2Icon
                  className="mt-0.5 size-4 shrink-0"
                  aria-hidden
                />
                {t("stopsSchedules", { count: summary.stoppingCount })}
              </p>
            ) : null}
            <p className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2.5 text-sm text-muted-foreground">
              <LockIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t("lockNote")}
            </p>

            <AlertDialogFooter>
              <AlertDialogCancel disabled={isPublishing}>
                {t("cancel")}
              </AlertDialogCancel>
              <AlertDialogAction isLoading={isPublishing} onClick={onConfirm}>
                <SendIcon data-icon="inline-start" />
                {t("confirm")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </>
        ) : null}
      </AlertDialogContent>
    </AlertDialog>
  );
}
