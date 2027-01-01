"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { CenteredShell } from "@/components/layout/centered-shell";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { reportUnexpectedWebError } from "@/lib/api/error-reporting";

export default function DashboardError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  const t = useTranslations("DashboardErrorPage");

  useEffect(() => {
    if (!error.digest) {
      reportUnexpectedWebError(error);
    }
  }, [error]);

  return (
    <CenteredShell>
      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription>{t("description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button onClick={retry}>{t("retry")}</Button>
        </CardContent>
      </Card>
    </CenteredShell>
  );
}
