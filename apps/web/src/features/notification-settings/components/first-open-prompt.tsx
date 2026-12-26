"use client";

import { useAuth } from "@clerk/nextjs";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { BellIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { usePushDevice } from "@/features/notifications/components/push-device-provider";
import { useCoarsePointer } from "@/hooks/use-coarse-pointer";
import { useIsMobile } from "@/hooks/use-mobile";
import { useNotificationSettings } from "../hooks/use-notification-settings";
import {
  firstOpenAnswer,
  runWhenQuiet,
  shouldAskOnFirstOpen,
} from "../lib/first-open";

const QUIET_MS = 1000;
const OPEN_POPUP =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

// Read on each call: blocked storage throws on the property itself.
const DEVICE_STORAGE = {
  getItem: (key: string) => window.localStorage.getItem(key),
  setItem: (key: string, value: string) =>
    window.localStorage.setItem(key, value),
};

/** Calls `run` once nothing is loading and no popup is open. */
function whenPageIsFree(queryClient: QueryClient, run: () => void) {
  return runWhenQuiet({
    isBusy: () =>
      queryClient.isFetching() > 0 ||
      document.querySelector(OPEN_POPUP) !== null,
    watch: (onChange) => {
      const unsubscribe = queryClient.getQueryCache().subscribe(onChange);
      // Popups are portals: opening and closing one adds and removes nodes.
      const observer = new MutationObserver(onChange);
      observer.observe(document.body, { childList: true, subtree: true });
      return () => {
        unsubscribe();
        observer.disconnect();
      };
    },
    run,
    delayMs: QUIET_MS,
  });
}

export function FirstOpenPrompt() {
  const { userId } = useAuth();

  // Keyed: the question and its answer belong to one person.
  return userId ? <Prompt key={userId} userId={userId} /> : null;
}

function Prompt({ userId }: { userId: string }) {
  const t = useTranslations("FirstOpen");
  const queryClient = useQueryClient();
  const { canAsk, turnOn } = usePushDevice();
  const { settings } = useNotificationSettings();
  const [open, setOpen] = useState(false);
  const popup = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();
  // A phone or tablet, whatever its width.
  const isTouch = useCoarsePointer();
  const { installed, permission } = canAsk;
  const enabled = settings?.enabled;

  useEffect(() => {
    const due = shouldAskOnFirstOpen({
      installed,
      permission,
      enabled,
      answered: firstOpenAnswer(DEVICE_STORAGE, userId).answered(),
    });
    if (open || !due) return;

    return whenPageIsFree(queryClient, () => setOpen(true));
  }, [open, installed, permission, enabled, userId, queryClient]);

  function close() {
    firstOpenAnswer(DEVICE_STORAGE, userId).remember();
    setOpen(false);
  }

  function accept() {
    // First: an iPhone asks only when called directly in the tap's handler.
    void turnOn();
    close();
  }

  const Title = isMobile ? SheetTitle : DialogTitle;
  const Description = isMobile ? SheetDescription : DialogDescription;
  const body = (
    <>
      <BellIcon aria-hidden className="size-8 text-primary" />
      <Title className="mt-3 text-lg leading-snug font-semibold text-balance">
        {t("title")}
      </Title>
      <Description className="mt-2 text-balance">
        {t(isTouch ? "description" : "descriptionComputer")}
      </Description>
      <Button type="button" className="mt-5 h-11 w-full" onClick={accept}>
        {t("turnOn")}
      </Button>
      <Button
        type="button"
        variant="ghost"
        className="mt-2 h-11 w-full"
        onClick={close}
      >
        {t("notNow")}
      </Button>
    </>
  );

  if (isMobile) {
    return (
      <Sheet open={open} onOpenChange={close}>
        {/* Focus stays off the buttons: nobody asked for this, so a stray Enter must not answer it. */}
        <SheetContent
          ref={popup}
          initialFocus={popup}
          side="bottom"
          showCloseButton={false}
          className="max-h-[90dvh] items-center gap-0 overflow-y-auto rounded-t-xl px-5 pt-7 pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-center outline-none"
        >
          {body}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        ref={popup}
        initialFocus={popup}
        showCloseButton={false}
        className="justify-items-center gap-0 text-center sm:max-w-sm"
      >
        {body}
      </DialogContent>
    </Dialog>
  );
}
