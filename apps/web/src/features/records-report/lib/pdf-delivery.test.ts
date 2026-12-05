import { describe, expect, it, vi } from "vitest";
import { pdfFileName, sharePdf } from "./pdf-delivery";

describe("pdfFileName", () => {
  it("reads the quoted filename the PDF route sends", () => {
    expect(
      pdfFileName(
        'inline; filename="haccp-journals-2026-11-01_2026-11-30.pdf"',
        "fallback.pdf",
      ),
    ).toBe("haccp-journals-2026-11-01_2026-11-30.pdf");
  });

  it("falls back without a header or a filename in it", () => {
    expect(pdfFileName(null, "fallback.pdf")).toBe("fallback.pdf");
    expect(pdfFileName("inline", "fallback.pdf")).toBe("fallback.pdf");
  });
});

describe("sharePdf", () => {
  const file = new File(["%PDF"], "journals.pdf", { type: "application/pdf" });

  it("hands the file to the share sheet", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    await expect(sharePdf(file, { canShare: () => true, share })).resolves.toBe(
      "shared",
    );
    expect(share).toHaveBeenCalledWith({ files: [file] });
  });

  it("reports a dismissed share sheet as cancelled, not a failure", async () => {
    const share = vi
      .fn()
      .mockRejectedValue(new DOMException("dismissed", "AbortError"));
    await expect(sharePdf(file, { canShare: () => true, share })).resolves.toBe(
      "cancelled",
    );
  });

  it("is unsupported where files cannot be shared", async () => {
    await expect(sharePdf(file, {})).resolves.toBe("unsupported");
    await expect(
      sharePdf(file, { canShare: () => false, share: vi.fn() }),
    ).resolves.toBe("unsupported");
  });

  it("rethrows any other share failure", async () => {
    const share = vi
      .fn()
      .mockRejectedValue(new DOMException("no gesture", "NotAllowedError"));
    await expect(
      sharePdf(file, { canShare: () => true, share }),
    ).rejects.toThrow("no gesture");
  });
});
