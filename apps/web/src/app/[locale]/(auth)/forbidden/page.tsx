import { getTranslations } from "next-intl/server";
import { StatusPage } from "@/components/layout/status-page";

export default async function ForbiddenPage() {
  const t = await getTranslations("ForbiddenPage");

  return <StatusPage code="403" message={t("description")} />;
}
