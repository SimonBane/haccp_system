import { type Locale } from "@/i18n/routing";
import { redirect } from "@/i18n/navigation";
import { checkPath } from "@/features/checks/lib/paths";

export default async function FormRedirect({
  params,
}: {
  params: Promise<{ locale: string; checkId: string }>;
}) {
  const { locale, checkId } = await params;
  redirect({ href: checkPath(checkId), locale: locale as Locale });
}
