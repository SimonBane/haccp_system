import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { PageContainer } from "@/components/layout/page-container";
import { parseCheckCard, parseCheckTab } from "@/features/checks/lib/paths";
import { FormBuilder } from "@/features/forms/components/builder/form-builder";
import { type Locale } from "@/i18n/routing";
import {
  getCheck,
  getTenantContext,
  listTargets,
  resolveActiveLocationId,
} from "@/lib/api-client";

export default async function EditCheckPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; formId: string }>;
  searchParams: Promise<{
    tab?: string | string[];
    card?: string | string[];
    schedule?: string | string[];
  }>;
}) {
  const { locale, formId } = await params;
  setRequestLocale(locale as Locale);

  const { tab, card, schedule } = await searchParams;
  const tenant = await getTenantContext();
  const locationId = await resolveActiveLocationId(tenant);
  const [check, targets] = await Promise.all([
    getCheck(locationId, formId),
    listTargets(locationId),
  ]);

  if (!check) notFound();
  const { form, schedules } = check;

  return (
    <PageContainer width="full" className="md:pt-0">
      <FormBuilder
        key={form.latestVersion.id}
        mode={{ kind: "edit", form }}
        initialView={parseCheckTab(tab)}
        initialSchedules={schedules}
        initialTargets={targets.items}
        initialLocationId={locationId}
        initialCard={parseCheckCard({ card, tab, schedule })}
      />
    </PageContainer>
  );
}
