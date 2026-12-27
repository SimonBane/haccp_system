import { Inter } from "next/font/google";
import type { ReactNode } from "react";
import { ThemeProvider } from "@/components/theme-provider";
import { cn } from "@/lib/utils";
import "./globals.css";

/** Cyrillic is not optional: without it every Bulgarian glyph silently falls back to the system font. */
const inter = Inter({
  subsets: ["latin", "cyrillic"],
  variable: "--font-sans",
});

/** Safari below 27.3 has no Temporal. A written script blocks the document until it has run, which `next/script` can't. */
const LOAD_TEMPORAL_IF_MISSING = `if(!globalThis.Temporal)document.write('<script src="/temporal-polyfill.js"><\\/script>')`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="bg"
      className={cn("antialiased", "font-sans", inter.variable)}
      suppressHydrationWarning
    >
      <body className="flex flex-col font-sans">
        {/* First in the body: the page's data comes later in the document, so nothing renders before this is done. */}
        <script
          dangerouslySetInnerHTML={{ __html: LOAD_TEMPORAL_IF_MISSING }}
        />
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
