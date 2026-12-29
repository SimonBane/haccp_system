"use client";

import { UserCheckIcon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

type Props = {
  title: string;
  description: string;
  /** Under the answers, and always in view. */
  footer: ReactNode;
  /** Moves the focus on closing: the control that had it is often gone. */
  onReturnFocus: () => void;
  /** Closed without a choice. */
  onClose: () => void;
  testId: string;
  children: ReactNode;
};

/** Asks whose record stays: a popup, or a sheet from the bottom of a phone. */
export function ClashDialog({
  title,
  description,
  footer,
  onReturnFocus,
  onClose,
  testId,
  children,
}: Props) {
  const t = useTranslations("TodayPage.clash");
  const popup = useRef<HTMLDivElement>(null);

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      {/* Not a button: an Enter meant for the next reading would choose. */}
      <AlertDialogContent
        ref={popup}
        initialFocus={popup}
        // Given an element, Base UI takes the first input in it, which opens a phone's keyboard.
        finalFocus={() => {
          onReturnFocus();
          return false;
        }}
        className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] gap-5 max-sm:top-auto max-sm:bottom-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:p-4 max-sm:pb-[calc(1rem+env(safe-area-inset-bottom))] max-sm:data-[size=default]:max-w-none"
        data-testid={testId}
      >
        <div className="flex items-start gap-4">
          <span
            aria-hidden
            className="flex size-12 shrink-0 items-center justify-center rounded-full bg-warning text-warning-foreground max-sm:hidden"
          >
            <UserCheckIcon className="size-6" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <AlertDialogTitle className="text-xl font-semibold wrap-anywhere">
              {title}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-base text-pretty wrap-anywhere text-foreground">
              {description}
            </AlertDialogDescription>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="-mt-1 -mr-2 max-sm:size-11"
            aria-label={t("later")}
            onClick={onClose}
            data-testid="clash-later"
          >
            <XIcon />
          </Button>
        </div>
        <div className="-mx-1 overflow-y-auto px-1">{children}</div>
        {footer}
      </AlertDialogContent>
    </AlertDialog>
  );
}
