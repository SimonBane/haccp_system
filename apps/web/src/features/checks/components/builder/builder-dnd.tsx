"use client";

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useTranslations } from "next-intl";
import { useId, useMemo, type CSSProperties, type ReactNode } from "react";
import type { BuilderField } from "../../lib/check-builder";

type Props = {
  fields: BuilderField[];
  onMove: (fieldId: string, toIndex: number) => void;
  children: ReactNode;
};

/** Reorders field cards by their grip. */
export function BuilderDnd({ fields, onMove, children }: Props) {
  const t = useTranslations("ChecksPage.builder");
  const id = useId();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const ids = useMemo(() => fields.map((field) => field.id), [fields]);

  function labelOf(fieldId: UniqueIdentifier) {
    const field = fields.find((f) => f.id === fieldId);
    return field?.label.trim() || t("untitled");
  }

  function positionOf(fieldId: UniqueIdentifier) {
    return ids.indexOf(String(fieldId)) + 1;
  }

  function handleDragEnd(event: DragEndEvent) {
    if (!event.over || event.over.id === event.active.id) return;
    const to = ids.indexOf(String(event.over.id));
    if (to !== -1) onMove(String(event.active.id), to);
  }

  const announcements: Announcements = {
    onDragStart: ({ active }) =>
      t("dnd.pickedUp", {
        label: labelOf(active.id),
        position: positionOf(active.id),
        count: ids.length,
      }),
    onDragOver: ({ active, over }) =>
      over
        ? t("dnd.movedTo", {
            label: labelOf(active.id),
            position: positionOf(over.id),
            count: ids.length,
          })
        : undefined,
    onDragEnd: ({ active, over }) =>
      over
        ? t("dnd.dropped", {
            label: labelOf(active.id),
            position: positionOf(over.id),
            count: ids.length,
          })
        : undefined,
    onDragCancel: ({ active }) =>
      t("dnd.cancelled", { label: labelOf(active.id) }),
  };

  return (
    <DndContext
      id={id}
      sensors={sensors}
      collisionDetection={closestCenter}
      accessibility={{
        announcements,
        screenReaderInstructions: { draggable: t("dnd.instructions") },
      }}
      onDragEnd={handleDragEnd}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  );
}

export function useSortableField(fieldId: string) {
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: fieldId });

  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
  };

  return {
    nodeRef: setNodeRef,
    handleRef: setActivatorNodeRef,
    handleProps: { ...attributes, ...listeners },
    style,
    isDragging,
  };
}
