"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { usePushDevice } from "./push-device-provider";

export const PUSH_ROW_TEXT = {
  turn_on: "prompt",
  install_first: "installFirst",
  blocked: "blocked",
} as const;

export function PushRow() {
  const t = useTranslations("Notifications.push");
  const { rowState, turnOn } = usePushDevice();

  if (rowState === "hidden") {
    return null;
  }

  return (
    <div className="flex flex-none items-center gap-3 border-t px-4 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
      <p className="min-w-0 flex-1 py-1 text-sm text-muted-foreground">
        {t(PUSH_ROW_TEXT[rowState])}
      </p>
      {rowState === "turn_on" ? (
        <Button
          type="button"
          variant="outline"
          className="h-(--control-h)"
          onClick={() => void turnOn()}
        >
          {t("turnOn")}
        </Button>
      ) : null}
    </div>
  );
}
