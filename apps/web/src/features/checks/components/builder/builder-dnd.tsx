"use client";

import { closestCenter } from "@dnd-kit/collision";
import {
  Accessibility,
  PointerActivationConstraints,
  type DragDropManager,
  type Draggable,
} from "@dnd-kit/dom";
import {
  DragDropProvider,
  KeyboardSensor,
  PointerSensor,
  type DragDropEventHandlers,
} from "@dnd-kit/react";
import { isSortable, useSortable } from "@dnd-kit/react/sortable";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

type Props = {
  onMove: (fieldId: string, toIndex: number) => void;
  children: ReactNode;
};

type FieldData = { label: string };
type Announcements = NonNullable<
  NonNullable<ConstructorParameters<typeof Accessibility>[1]>["announcements"]
>;
type DragEndHandler = NonNullable<DragDropEventHandlers["onDragEnd"]>;

const SENSORS = [
  PointerSensor.configure({
    activationConstraints: [
      new PointerActivationConstraints.Distance({ value: 6 }),
    ],
  }),
  KeyboardSensor,
];

const labelOf = (field: Draggable) => (field.data as FieldData).label;
const countOf = (manager: DragDropManager) =>
  [...manager.registry.droppables].length;

/** Reorders field cards by their grip. */
export function BuilderDnd({ onMove, children }: Props) {
  const t = useTranslations("ChecksPage.builder");

  // The plugin keeps the first announcements it is given, so they read the drag and never props.
  const announcements: Announcements = {
    dragstart: ({ operation: { source } }, manager) =>
      isSortable(source)
        ? t("dnd.pickedUp", {
            label: labelOf(source),
            position: source.index + 1,
            count: countOf(manager),
          })
        : undefined,
    // Once the list has made room, the field is over itself: nothing new to say.
    dragover: ({ operation: { source, target } }, manager) =>
      source && isSortable(target) && target.id !== source.id
        ? t("dnd.movedTo", {
            label: labelOf(source),
            position: target.index + 1,
            count: countOf(manager),
          })
        : undefined,
    dragend: ({ operation: { source }, canceled }, manager) => {
      if (!isSortable(source)) return undefined;
      const label = labelOf(source);
      return canceled
        ? t("dnd.cancelled", { label })
        : t("dnd.dropped", {
            label,
            position: source.index + 1,
            count: countOf(manager),
          });
    },
  };

  const handleDragEnd: DragEndHandler = ({ operation, canceled }) => {
    const { source } = operation;
    if (canceled || !isSortable(source)) return;
    if (source.index !== source.initialIndex) {
      onMove(String(source.id), source.index);
    }
  };

  return (
    <DragDropProvider
      sensors={SENSORS}
      plugins={(defaults) => [
        ...defaults,
        Accessibility.configure({
          announcements,
          screenReaderInstructions: { draggable: t("dnd.instructions") },
        }),
      ]}
      onDragEnd={handleDragEnd}
    >
      {children}
    </DragDropProvider>
  );
}

/** `label` is what a screen reader calls the field while it is dragged. */
export function useSortableField(
  fieldId: string,
  index: number,
  label: string,
) {
  const { ref, handleRef, isDragging } = useSortable({
    id: fieldId,
    index,
    // The default needs the pointer over a card, so a drop past the last one would not land last.
    collisionDetector: closestCenter,
    data: { label } satisfies FieldData,
  });
  return { ref, handleRef, isDragging };
}
