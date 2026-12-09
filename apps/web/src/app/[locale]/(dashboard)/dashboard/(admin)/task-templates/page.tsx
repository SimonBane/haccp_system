import { type Locale } from "@/i18n/routing";
import { redirect } from "@/i18n/navigation";
import { CHECKS_PATH } from "@/features/checks/lib/paths";

export default async function TasksRedirect({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  redirect({ href: CHECKS_PATH, locale: locale as Locale });
}
