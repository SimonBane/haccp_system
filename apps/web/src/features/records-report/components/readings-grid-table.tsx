import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type {
  GridAction,
  GridBlock,
  GridCell,
  ReadingsGrid,
} from "../lib/journal-document";
import { FailValue, JournalTableFrame, journalTable } from "./journal-table";

function CellValue({ cell }: { cell: GridCell | null }) {
  const t = useTranslations("RecordsReportPage");
  // A time nobody recorded stays blank, the way a paper journal leaves it.
  if (!cell || cell.text === "") return null;

  return (
    <span className="inline-flex flex-col items-end whitespace-nowrap">
      {cell.voided ? (
        <span className="text-muted-foreground line-through">{cell.text}</span>
      ) : cell.fails ? (
        <FailValue>{cell.text}</FailValue>
      ) : (
        <span>{cell.text}</span>
      )}
      {cell.late ? (
        <span className="text-xs text-muted-foreground">{t("lateSuffix")}</span>
      ) : null}
    </span>
  );
}

/** What was done about a failure, under its row as in the PDF. */
function RowNotes({
  actions,
  voidedTimes,
}: {
  actions: GridAction[];
  voidedTimes: string[];
}) {
  const t = useTranslations("RecordsReportPage");

  return (
    <div className="flex flex-col gap-1">
      {actions.map((action) => (
        <p
          key={action.time}
          className={cn(
            journalTable.note,
            "rounded-sm border border-l-2 border-destructive/25 border-l-destructive bg-white px-2 py-1 [overflow-wrap:anywhere]",
          )}
        >
          <span className="font-semibold text-destructive">
            {`${t("fields.correctiveAction")} (${action.time}): `}
          </span>
          {action.text ?? (
            <span className="font-semibold text-destructive">
              {t("deviations.noAction")}
            </span>
          )}
        </p>
      ))}
      {voidedTimes.map((time) => (
        <p
          key={time}
          className={cn(
            journalTable.note,
            "rounded-sm border border-l-2 border-l-muted-foreground/40 bg-white px-2 py-1 text-muted-foreground",
          )}
        >
          {t("journal.voidedAt", { time })}
        </p>
      ))}
    </div>
  );
}

export function ReadingsGridTable({
  grid,
  block,
  title,
}: {
  grid: ReadingsGrid;
  block: GridBlock;
  /** The item, or the journal itself for a check kept for the whole location. */
  title: string;
}) {
  const t = useTranslations("RecordsReportPage");

  return (
    <JournalTableFrame
      title={title}
      aside={
        block.norm === null ? undefined : (
          <span className="tabular-nums">
            <span className="font-semibold">{t("journal.norm")}</span>{" "}
            {block.norm}
          </span>
        )
      }
    >
      <thead>
        <tr>
          <th scope="col" className={cn(journalTable.head, "w-24")}>
            {t("columns.date")}
          </th>
          {grid.times.map((time) => (
            <th
              key={time}
              scope="col"
              className={cn(journalTable.head, "w-24 text-right")}
            >
              {time}
            </th>
          ))}
          <th scope="col" className={journalTable.head}>
            {t("columns.by")}
          </th>
        </tr>
      </thead>
      {block.rows.map((row, index) => {
        const noted =
          row.correctiveActions.length > 0 || row.voidedTimes.length > 0;
        return (
          <tbody
            key={row.date}
            data-report-record
            className={cn(
              "last:[&>tr:last-child>td]:border-b-0",
              index % 2 === 1 && journalTable.shaded,
            )}
          >
            <tr data-report-entry>
              <td
                className={cn(
                  journalTable.cell,
                  "font-semibold whitespace-nowrap",
                  noted && "border-b-0",
                )}
              >
                {row.date}
              </td>
              {row.cells.map((cell, cellIndex) => (
                <td
                  key={grid.times[cellIndex]}
                  className={cn(
                    journalTable.cell,
                    "text-right",
                    noted && "border-b-0",
                  )}
                >
                  <CellValue cell={cell} />
                </td>
              ))}
              <td
                className={cn(
                  journalTable.cell,
                  journalTable.by,
                  "[overflow-wrap:anywhere]",
                  noted && "border-b-0",
                )}
              >
                {row.recordedBy.join(", ")}
              </td>
            </tr>
            {noted ? (
              <tr>
                <td className={cn(journalTable.cell, "pt-0")} />
                <td
                  colSpan={grid.times.length + 1}
                  className={cn(journalTable.cell, "pt-0 pb-2.5")}
                >
                  <RowNotes
                    actions={row.correctiveActions}
                    voidedTimes={row.voidedTimes}
                  />
                </td>
              </tr>
            ) : null}
          </tbody>
        );
      })}
    </JournalTableFrame>
  );
}
