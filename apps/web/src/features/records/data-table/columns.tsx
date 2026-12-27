"use client";

import type { RecordItem, UserSummary } from "@haccp/shared";
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import type { DataTableColumnDef } from "@/components/ui/data-table/table-features";
import {
  OutcomeBadge,
  RecordOutcomeBadge,
} from "@/features/records/components/record-outcome-badge";
import type { RecordFormat } from "@/features/records/hooks/use-record-format";
import {
  recordNameInRoom,
  roomDoneCount,
  roomExceptions,
  roomOutcome,
  roomRecorders,
  type RecordsListRow,
  type RecordsRoom,
} from "@/features/records/lib/record-rooms";
import {
  RECORD_OUTCOME,
  recordOutcome,
  type RecordOutcome,
} from "@/features/records/lib/records-outcome";
import { cn } from "@/lib/utils";

/** A folded room names this many rows that need a look before it counts the rest. */
const ROOM_EXCEPTIONS_SHOWN = 2;

export type RecordsColumnCopy = {
  time: string;
  check: string;
  answers: string;
  recordedBy: string;
  result: string;
  details: string;
  noReading: string;
  notRecorded: string;
  wholeRoom: string;
  viewRecord: (name: string, time: string) => string;
  checks: (count: number) => string;
  done: (done: number, total: number) => string;
  people: (count: number) => string;
  more: (count: number) => string;
  outcome: (outcome: RecordOutcome) => string;
  showRoom: (name: string, time: string) => string;
  hideRoom: (name: string, time: string) => string;
};

export function getRecordsColumns(input: {
  copy: RecordsColumnCopy;
  format: RecordFormat;
  onOpen: (item: RecordItem) => void;
  onToggleRoom: (room: RecordsRoom) => void;
}): DataTableColumnDef<RecordsListRow>[] {
  const { copy, format, onOpen, onToggleRoom } = input;

  const person = (user: UserSummary | null) => (
    <div className="flex items-center gap-2">
      <Avatar size="sm">
        <AvatarFallback>{format.initials(user)}</AvatarFallback>
      </Avatar>
      <span>{format.person(user)}</span>
    </div>
  );

  const nameOf = (row: Extract<RecordsListRow, { kind: "record" }>) =>
    row.room
      ? (recordNameInRoom(row.item, row.room.area) ?? copy.wholeRoom)
      : format.heading(row.item).primary;

  return [
    {
      // Time is the only sort: day headings need rows in date order.
      id: "entryAt",
      accessorFn: (row) =>
        row.kind === "room"
          ? `${row.room.entryDate} ${row.room.entryTime}`
          : `${row.item.entryDate} ${row.item.entryTime}`,
      meta: { className: "w-px pr-0!" },
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={copy.time} />
      ),
      cell: ({ row }) =>
        row.original.kind === "record" && row.original.room ? null : (
          <span className="text-muted-foreground tabular-nums">
            {row.original.kind === "room"
              ? row.original.room.entryTime
              : row.original.item.entryTime}
          </span>
        ),
    },
    {
      id: "title",
      enableSorting: false,
      header: () => copy.check,
      cell: ({ row }) => {
        const entry = row.original;
        if (entry.kind === "room") {
          return (
            <div className="flex flex-col">
              <span className="font-medium">{entry.room.area.name}</span>
              <span className="text-muted-foreground">
                {entry.room.title} · {copy.checks(entry.room.items.length)}
              </span>
            </div>
          );
        }
        if (entry.room) {
          return <span className="pl-4">{nameOf(entry)}</span>;
        }
        const heading = format.heading(entry.item);
        return (
          <div className="flex flex-col">
            <span className="font-medium">{heading.primary}</span>
            <span className="text-muted-foreground">{heading.secondary}</span>
          </div>
        );
      },
    },
    {
      id: "answers",
      enableSorting: false,
      header: () => copy.answers,
      cell: ({ row }) => {
        const entry = row.original;
        if (entry.kind === "room") {
          const exceptions = roomExceptions(entry.room);
          const total = entry.room.items.length;
          if (exceptions.length === 0) {
            const done = roomDoneCount(entry.room);
            return (
              <span
                className={cn(
                  "tabular-nums",
                  done === 0 && "text-muted-foreground",
                )}
              >
                {copy.done(done, total)}
              </span>
            );
          }
          const hidden = exceptions.length - ROOM_EXCEPTIONS_SHOWN;
          return (
            <div className="flex max-w-72 flex-col">
              {exceptions.slice(0, ROOM_EXCEPTIONS_SHOWN).map((item) => {
                const outcome = recordOutcome(item);
                const attention = outcome === RECORD_OUTCOME.ATTENTION;
                const name =
                  recordNameInRoom(item, entry.room.area) ?? copy.wholeRoom;
                const detail =
                  (attention ? format.summary(item) : null) ??
                  copy.outcome(outcome);
                return (
                  <span
                    key={item.id}
                    className={cn(
                      "line-clamp-1",
                      attention
                        ? "font-medium text-destructive"
                        : "text-muted-foreground",
                    )}
                  >
                    {name}: {detail}
                  </span>
                );
              })}
              {hidden > 0 ? (
                <span className="text-xs text-muted-foreground">
                  {copy.more(hidden)}
                </span>
              ) : null}
            </div>
          );
        }

        const outcome = recordOutcome(entry.item);
        const summary = format.summary(entry.item);
        const limits = format.failingLimits(entry.item);
        return (
          <div className="flex max-w-72 flex-col">
            <span
              className={cn(
                "line-clamp-2 tabular-nums",
                outcome === RECORD_OUTCOME.ATTENTION &&
                  "font-medium text-destructive",
                (outcome === RECORD_OUTCOME.MISSED ||
                  outcome === RECORD_OUTCOME.VOIDED) &&
                  "text-muted-foreground",
                outcome === RECORD_OUTCOME.VOIDED && "line-through",
              )}
            >
              {summary ?? copy.noReading}
            </span>
            {limits ? (
              <span className="text-xs text-muted-foreground tabular-nums">
                {limits}
              </span>
            ) : null}
          </div>
        );
      },
    },
    {
      id: "recordedBy",
      enableSorting: false,
      header: () => copy.recordedBy,
      cell: ({ row }) => {
        const entry = row.original;
        if (entry.kind === "room") {
          const recorders = roomRecorders(entry.room);
          if (recorders.length === 1) return person(recorders[0]);
          return (
            <span
              className={cn(recorders.length === 0 && "text-muted-foreground")}
            >
              {recorders.length === 0
                ? copy.notRecorded
                : copy.people(recorders.length)}
            </span>
          );
        }

        const record = entry.item.record;
        return record ? (
          person(record.recordedBy)
        ) : (
          <span className="text-muted-foreground">{copy.notRecorded}</span>
        );
      },
    },
    {
      id: "result",
      enableSorting: false,
      header: () => copy.result,
      cell: ({ row }) =>
        row.original.kind === "room" ? (
          <OutcomeBadge outcome={roomOutcome(row.original.room)} />
        ) : (
          <RecordOutcomeBadge item={row.original.item} />
        ),
    },
    {
      id: "actions",
      enableSorting: false,
      header: () => <span className="sr-only">{copy.details}</span>,
      cell: ({ row }) => {
        const entry = row.original;
        if (entry.kind === "room") {
          const label = entry.expanded ? copy.hideRoom : copy.showRoom;
          return (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground"
              aria-expanded={entry.expanded}
              aria-label={label(entry.room.area.name, entry.room.entryTime)}
              onClick={() => onToggleRoom(entry.room)}
            >
              <ChevronDownIcon
                className={cn(
                  "transition-transform",
                  entry.expanded && "rotate-180",
                )}
              />
            </Button>
          );
        }
        return (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground"
            aria-label={copy.viewRecord(nameOf(entry), entry.item.entryTime)}
            onClick={() => onOpen(entry.item)}
          >
            <ChevronRightIcon />
          </Button>
        );
      },
    },
  ];
}
