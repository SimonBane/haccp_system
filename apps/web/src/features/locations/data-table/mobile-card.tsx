"use client";

import type { LocationResponse } from "@haccp/shared";
import { MapPinIcon } from "lucide-react";
import type { useTranslations } from "next-intl";
import {
  MobileListBadge,
  MobileListRow,
} from "@/components/ui/data-table/data-table-mobile-list";
import type { DataTableRow } from "@/components/ui/data-table/table-features";

type LocationsTranslations = ReturnType<
  typeof useTranslations<"LocationsPage">
>;

type LocationsMobileRowProps = {
  row: DataTableRow<LocationResponse>;
  t: LocationsTranslations;
};

export function LocationsMobileCard({ row, t }: LocationsMobileRowProps) {
  const location = row.original;

  return (
    <MobileListRow
      leading={
        <MapPinIcon className="size-5 text-muted-foreground" aria-hidden />
      }
      title={location.name}
      trailing={
        location.isDefault ? (
          <MobileListBadge>{t("status.default")}</MobileListBadge>
        ) : null
      }
    />
  );
}
