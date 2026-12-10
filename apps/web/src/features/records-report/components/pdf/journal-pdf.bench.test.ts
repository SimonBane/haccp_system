import { describe, expect, it } from "vitest";
import { logDocument, TEST_LABELS } from "../../lib/pdf/fixtures";
import { renderJournalPdf } from "./journal-pdf";

// Opt-in: `PDF_BENCH=1` renders a report at the print cap of 5000 rows.
describe.skipIf(!process.env.PDF_BENCH)(
  "renderJournalPdf at the print cap",
  () => {
    it("renders 5000 rows in under twenty seconds", async () => {
      const documents = Array.from({ length: 10 }, (_, index) => ({
        ...logDocument({ fields: 6, days: 25, rowsPerDay: 20, failEvery: 7 }),
        id: `log-${index}`,
      }));

      const started = performance.now();
      const pdf = await renderJournalPdf({
        labels: TEST_LABELS,
        context: "Месарница · 01.11.2026 – 30.11.2026",
        documents,
        deviations: null,
      });
      const elapsed = performance.now() - started;
      const pages =
        pdf.toString("latin1").match(/\/Type \/Page\b/g)?.length ?? 0;
      console.log(
        `render: 5000 rows, ${pages} pages, ${Math.round(elapsed)} ms`,
      );

      expect(elapsed).toBeLessThan(20_000);
    }, 120_000);
  },
);
