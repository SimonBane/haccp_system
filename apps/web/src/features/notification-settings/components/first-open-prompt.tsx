"use client";

import { useAuth } from "@clerk/nextjs";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { BellIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useEffectEvent, useRef, useState } from "react";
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
import { createAnswerGuard } from "@/lib/popup-guard";
import { isIosDevice } from "@/lib/push/push-row-state";
import { useNotificationSettings } from "../hooks/use-notification-settings";
import {
  firstOpenAnswer,
  isPageBusy,
  runWhenQuiet,
  shouldAskOnFirstOpen,
} from "../lib/first-open";

const QUIET_MS = 1000;
/** Counted from the end of the opening animation, or from opening where there is none. */
const ANSWER_MARGIN_MS = 400;

// Read on each call: blocked storage throws on the property itself.
const DEVICE_STORAGE = {
  getItem: (key: string) => window.localStorage.getItem(key),
  setItem: (key: string, value: string) =>
    window.localStorage.setItem(key, value),
};

/** Only its two buttons close it: a press outside or Escape decides nothing. */
const stayOpen = (_open: boolean, details?: { cancel: () => void }) =>
  details?.cancel();

/** Calls `run` once the page has loaded and the person is not in the middle of something. */
function whenPageIsFree(queryClient: QueryClient, run: () => void) {
  return runWhenQuiet({
    isBusy: () =>
      isPageBusy({
        isFetching: queryClient.isFetching() > 0,
        root: document,
        focused: document.activeElement,
      }),
    watch: (onChange) => {
      const unsubscribe = queryClient.getQueryCache().subscribe(onChange);
      // Popups are portals: opening and closing one adds and removes nodes.
      const observer = new MutationObserver(onChange);
      observer.observe(document.body, { childList: true, subtree: true });
      // Moving focus changes neither the cache nor the DOM.
      document.addEventListener("focusin", onChange);
      document.addEventListener("focusout", onChange);
      return () => {
        unsubscribe();
        observer.disconnect();
        document.removeEventListener("focusin", onChange);
        document.removeEventListener("focusout", onChange);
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
  const [guard] = useState(() => createAnswerGuard(ANSWER_MARGIN_MS));
  const isMobile = useIsMobile();
  const isTouch = useCoarsePointer();
  const { installed, permission } = canAsk;
  const enabled = settings?.enabled;

  const ask = useEffectEvent(() => {
    // An iPad with a trackpad can count as a computer, but still asks only after a tap.
    if (isTouch || isIosDevice(navigator)) {
      setOpen(true);
      return;
    }
    firstOpenAnswer(DEVICE_STORAGE, userId).remember();
    // Safari and Firefox may refuse without a click; the bell and Settings remain.
    turnOn().catch(() => undefined);
  });

  useEffect(() => {
    const due = shouldAskOnFirstOpen({
      installed,
      permission,
      enabled,
      answered: firstOpenAnswer(DEVICE_STORAGE, userId).answered(),
    });
    if (open || !due) return;

    return whenPageIsFree(queryClient, () => ask());
  }, [open, installed, permission, enabled, userId, queryClient]);

  function answered() {
    firstOpenAnswer(DEVICE_STORAGE, userId).remember();
    setOpen(false);
  }

  function decline() {
    if (guard.accepts()) answered();
  }

  function accept() {
    if (!guard.accepts()) return;
    // Before anything else: an iPhone asks only when called directly in the tap's handler.
    void turnOn();
    answered();
  }

  function arrive(isOpen: boolean) {
    if (isOpen) guard.arrived();
  }

  const Title = isMobile ? SheetTitle : DialogTitle;
  const Description = isMobile ? SheetDescription : DialogDescription;
  const turnOnButton = (
    <Button type="button" className="h-11 w-full" onClick={accept}>
      {t("turnOn")}
    </Button>
  );
  const notNowButton = (
    <Button
      type="button"
      // Outlined in the row, as the app's cancel buttons.
      variant={isMobile ? "ghost" : "outline"}
      className="h-11 w-full"
      onClick={decline}
    >
      {t("notNow")}
    </Button>
  );
  const body = (
    <>
      <BellIcon aria-hidden className="size-8 text-primary dark:text-chart-2" />
      <Title className="mt-3 text-lg leading-snug font-semibold text-balance">
        {t("title")}
      </Title>
      <Description className="mt-2 text-balance">
        {t("description")}
      </Description>
      {/* In a row the main action comes last, as in the app's dialogs. */}
      {isMobile ? (
        <div className="mt-5 flex w-full flex-col gap-2">
          {turnOnButton}
          {notNowButton}
        </div>
      ) : (
        <div className="mt-5 grid w-full grid-cols-2 gap-2">
          {notNowButton}
          {turnOnButton}
        </div>
      )}
    </>
  );

  if (isMobile) {
    return (
      <Sheet open={open} onOpenChange={stayOpen} onOpenChangeComplete={arrive}>
        {/* Focus stays off the buttons: nobody asked for this, so a stray Enter must not answer it. */}
        <SheetContent
          ref={popup}
          initialFocus={popup}
          side="bottom"
          showCloseButton={false}
          className="max-h-[90dvh] items-center gap-0 overflow-y-auto rounded-t-xl px-5 pt-7 pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-center outline-none motion-reduce:duration-0"
        >
          {body}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog open={open} onOpenChange={stayOpen} onOpenChangeComplete={arrive}>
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
