import { type Locale } from "@/i18n/routing";
import { redirect } from "@/i18n/navigation";
import { checkPath } from "@/features/checks/lib/paths";

export default async function FormRedirect({
  params,
}: {
  params: Promise<{ locale: string; formId: string }>;
}) {
  const { locale, formId } = await params;
  redirect({ href: checkPath(formId), locale: locale as Locale });
}
