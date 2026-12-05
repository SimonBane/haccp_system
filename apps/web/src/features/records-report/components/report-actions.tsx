"use client";

import { ArrowLeftIcon, FileDownIcon, PrinterIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type RefObject } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useStandaloneDisplay } from "@/hooks/use-standalone-display";
import { Link } from "@/i18n/navigation";
import {
  downloadFile,
  fetchPdf,
  sharePdf,
} from "@/features/records-report/lib/pdf-delivery";

const FALLBACK_PDF_NAME = "haccp-journals.pdf";

/** Screen-only chrome: `print:hidden` keeps the controls out of the printed document. */
export function ReportActions({
  backHref,
  pdfHref,
}: {
  backHref: string;
  /** Journals print from a server-built PDF; other layouts use the browser's print. */
  pdfHref: string | null;
}) {
  const t = useTranslations("RecordsReportPage.actions");
  const standalone = useStandaloneDisplay();

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
      <Button
        variant="outline"
        render={<Link href={backHref} />}
        nativeButton={false}
      >
        <ArrowLeftIcon data-icon="inline-start" />
        {t("back")}
      </Button>
      {pdfHref === null ? (
        <Button onClick={() => window.print()}>
          <PrinterIcon data-icon="inline-start" />
          {t("print")}
        </Button>
      ) : standalone ? (
        <SharePdfButton href={pdfHref} />
      ) : (
        <Button
          render={<a href={pdfHref} target="_blank" rel="noopener" />}
          nativeButton={false}
        >
          <FileDownIcon data-icon="inline-start" />
          {t("pdf")}
        </Button>
      )}
    </div>
  );
}

/**
 * An installed app opens a same-site PDF in place with no way back, so it hands the file to
 * the share sheet instead (Save to Files, Print, …).
 */
function SharePdfButton({ href }: { href: string }) {
  const t = useTranslations("RecordsReportPage.actions");
  const pdf = useRef<PendingPdf | null>(null);
  const [busy, setBusy] = useState(false);

  // Fetched ahead: Safari refuses `share()` once the tap's user activation has expired.
  useEffect(() => {
    if (pdf.current?.href !== href) loadPdf(pdf, href);
  }, [href]);

  const onClick = async () => {
    setBusy(true);
    try {
      const file = await (pdf.current?.href === href
        ? pdf.current.file
        : loadPdf(pdf, href));
      if ((await sharePdf(file, navigator)) === "unsupported") {
        downloadFile(file);
      }
    } catch {
      toast.error(t("pdfError"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button onClick={onClick} disabled={busy}>
      {busy ? (
        <Spinner data-icon="inline-start" />
      ) : (
        <FileDownIcon data-icon="inline-start" />
      )}
      {t("pdf")}
    </Button>
  );
}

type PendingPdf = { href: string; file: Promise<File> };

/** A failed fetch clears the slot so the next tap retries. */
function loadPdf(slot: RefObject<PendingPdf | null>, href: string) {
  const pending = { href, file: fetchPdf(href, FALLBACK_PDF_NAME) };
  pending.file.catch(() => {
    if (slot.current === pending) slot.current = null;
  });
  slot.current = pending;
  return pending.file;
}
