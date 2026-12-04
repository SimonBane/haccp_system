import { describe, expect, it } from "vitest";
import { journalTable } from "./adapters";
import { logDocument, TEST_LABELS } from "./fixtures";
import { planJournal } from "./journal-layout";

// Opt-in: `PDF_BENCH=1` lays out a report at the print cap of 5000 rows.
describe.skipIf(!process.env.PDF_BENCH)("planJournal at the print cap", () => {
  it("lays out 5000 rows in under five seconds", () => {
    const documents = Array.from({ length: 10 }, (_, index) => ({
      ...logDocument({ fields: 6, days: 25, rowsPerDay: 20, failEvery: 7 }),
      id: `log-${index}`,
    }));

    const started = performance.now();
    const pages = documents.reduce(
      (sum, document) =>
        sum +
        planJournal(journalTable(document, TEST_LABELS), {
          title: document.name,
          subtitle: "Месарница · 01.11.2026 – 30.11.2026",
          running: { name: document.name, context: "Месарница" },
          signOff: true,
        }).pages.length,
      0,
    );
    const elapsed = performance.now() - started;
    console.log(`layout: 5000 rows, ${pages} pages, ${Math.round(elapsed)} ms`);

    expect(elapsed).toBeLessThan(5000);
  }, 60_000);
});
