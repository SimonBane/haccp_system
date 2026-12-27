"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { TARGET_KIND_ICONS } from "@/features/targets/lib/target-kinds";

type TargetsOnboardingProps = {
  onAddArea: () => void;
  onAddEquipment: () => void;
};

export function TargetsOnboarding({
  onAddArea,
  onAddEquipment,
}: TargetsOnboardingProps) {
  const t = useTranslations("TargetsPage.onboarding");
  const AreaIcon = TARGET_KIND_ICONS.area;
  const EquipmentIcon = TARGET_KIND_ICONS.equipment;

  return (
    <Empty className="border border-dashed">
      <EmptyHeader className="max-w-none">
        <EmptyMedia variant="icon">
          <AreaIcon />
        </EmptyMedia>
        <EmptyTitle>{t("title")}</EmptyTitle>
        <EmptyDescription>{t("description")}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="flex-row flex-wrap justify-center gap-3">
        <Button type="button" onClick={onAddArea}>
          <AreaIcon data-icon="inline-start" />
          {t("addArea")}
        </Button>
        <Button type="button" variant="outline" onClick={onAddEquipment}>
          <EquipmentIcon data-icon="inline-start" />
          {t("addEquipment")}
        </Button>
      </EmptyContent>
    </Empty>
  );
}
