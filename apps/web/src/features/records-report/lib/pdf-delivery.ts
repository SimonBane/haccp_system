export type ShareOutcome = "shared" | "cancelled" | "unsupported";

type FileSharing = {
  canShare?: (data: ShareData) => boolean;
  share?: (data: ShareData) => Promise<void>;
};

export function pdfFileName(
  disposition: string | null,
  fallback: string,
): string {
  return disposition?.match(/filename="([^"]+)"/)?.[1] ?? fallback;
}

export async function sharePdf(
  file: File,
  navigator: FileSharing,
): Promise<ShareOutcome> {
  const data = { files: [file] };
  if (!navigator.share || !navigator.canShare?.(data)) return "unsupported";
  try {
    await navigator.share(data);
    return "shared";
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return "cancelled";
    }
    throw error;
  }
}

export async function fetchPdf(href: string, fallbackName: string) {
  const response = await fetch(href, { credentials: "same-origin" });
  if (!response.ok) throw new Error(`PDF request failed: ${response.status}`);
  const name = pdfFileName(
    response.headers.get("content-disposition"),
    fallbackName,
  );
  return new File([await response.blob()], name, { type: "application/pdf" });
}

export function downloadFile(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
