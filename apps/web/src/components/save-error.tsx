"use client";

import { useTranslations } from "next-intl";
import { getApiErrorPresentation } from "@/lib/api/error-presentation";

/** Shown by the control whose change failed: phones have no toasts. */
export function SaveError({
  error,
  title,
}: {
  error: Error | null;
  /** Says what failed, where the control that would say it isn't. */
  title?: string;
}) {
  const t = useTranslations("ApiErrors");

  if (!error) {
    return null;
  }

  const { message, description } = getApiErrorPresentation(error, t);

  return (
    <p role="alert" className="pt-2 text-destructive">
      {title ? <span className="block">{title}</span> : null}
      {message}
      {description ? ` ${description}` : null}
    </p>
  );
}
