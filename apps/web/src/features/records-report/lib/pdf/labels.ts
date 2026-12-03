import type { ChecklistSummary } from "../journal-document";
import type { ReportStatus } from "../report-rows";

/** Every printed word arrives translated: the PDF has no next-intl provider to read from. */
export type JournalPdfLabels = {
  documentTitle: string;
  brand: string;
  title: string;
  position: (index: number, total: number) => string;
  empty: { title: string; description: string };
  columns: {
    date: string;
    time: string;
    item: string;
    task: string;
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
  deviationsTitle: string;
  deviationsEmpty: string;
};
