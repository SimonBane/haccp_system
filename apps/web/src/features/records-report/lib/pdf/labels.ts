import type { ChecklistSummary } from "../journal-document";
import type { ReportStatus } from "../report-rows";

/** Every printed word arrives translated: the PDF has no next-intl provider to read from. */
export type JournalPdfLabels = {
  documentTitle: string;
  brand: string;
  empty: { title: string; description: string };
  columns: {
    date: string;
    time: string;
    item: string;
    check: string;
    result: string;
    by: string;
    correctiveAction: string;
    whatFailed: string;
  };
  status: Record<ReportStatus, string>;
  lateSuffix: string;
  unknownUser: string;
  entryCount: (count: number) => string;
  norm: string;
  noAction: string;
  voidedAt: (time: string) => string;
  sheetSummary: (summary: ChecklistSummary) => string;
  limit: (limit: string) => string;
  checkedBy: string;
  signatureDate: string;
  page: (page: number, total: number) => string;
  /** After a heading whose section carries on from the previous page. */
  continued: string;
  deviationsTitle: string;
  deviationsEmpty: string;
};
