"use client";

import { useTranslations } from "next-intl";
import { getApiErrorPresentation } from "@/lib/api/error-presentation";

/** Shown by the control whose change failed: phones have no toasts. */
export function SaveError({ error }: { error: Error | null }) {
  const t = useTranslations("ApiErrors");

  if (!error) {
    return null;
  }

  const { message, description } = getApiErrorPresentation(error, t);

  return (
    <p role="alert" className="pt-2 text-destructive">
      {message}
      {description ? ` ${description}` : null}
    </p>
  );
}
