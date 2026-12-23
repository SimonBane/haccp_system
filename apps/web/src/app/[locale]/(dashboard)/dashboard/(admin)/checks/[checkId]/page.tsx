import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { PageContainer } from "@/components/layout/page-container";
import { parseCheckCard, parseCheckTab } from "@/features/checks/lib/paths";
import { CheckBuilder } from "@/features/checks/components/builder/check-builder";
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
  params: Promise<{ locale: string; checkId: string }>;
  searchParams: Promise<{
    tab?: string | string[];
    card?: string | string[];
    schedule?: string | string[];
  }>;
}) {
  const { locale, checkId } = await params;
  setRequestLocale(locale as Locale);

  const { tab, card, schedule } = await searchParams;
  const tenant = await getTenantContext();
  const locationId = await resolveActiveLocationId(tenant);
  const [found, targets] = await Promise.all([
    getCheck(locationId, checkId),
    listTargets(locationId),
  ]);

  if (!found) notFound();
  const { check, schedules, reminders } = found;

  return (
    <PageContainer width="full" className="md:pt-0">
      <CheckBuilder
        key={check.latestVersion.id}
        mode={{ kind: "edit", check }}
        initialView={parseCheckTab(tab)}
        initialSchedules={schedules}
        initialReminders={reminders}
        initialTargets={targets.items}
        initialLocationId={locationId}
        initialCard={parseCheckCard({ card, tab, schedule })}
      />
    </PageContainer>
  );
}
