import { CopyPlusIcon, PencilIcon, Trash2Icon } from "lucide-react";
import { createElement } from "react";
import type { useTranslations } from "next-intl";
import type { RowAction } from "@/components/ui/data-table/row-action";
import type { CheckRow } from "../lib/check-rows";

type ChecksTranslations = ReturnType<typeof useTranslations<"ChecksPage">>;

type Params = {
  t: ChecksTranslations;
  onEdit: (row: CheckRow) => void;
  onDuplicate: (row: CheckRow) => void;
  onDelete: (row: CheckRow) => void;
};

export function getCheckRowActions({
  t,
  onEdit,
  onDuplicate,
  onDelete,
}: Params) {
  return (row: CheckRow): RowAction[] => [
    {
      id: "edit",
      label: t("edit"),
      role: "primary",
      icon: createElement(PencilIcon),
      onSelect: () => onEdit(row),
    },
    {
      id: "duplicate",
      label: t("duplicate"),
      icon: createElement(CopyPlusIcon),
      onSelect: () => onDuplicate(row),
    },
    {
      id: "delete",
      label: t("delete"),
      role: "destructive",
      icon: createElement(Trash2Icon),
      onSelect: () => onDelete(row),
    },
  ];
}
