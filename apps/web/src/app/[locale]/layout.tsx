import { getTranslations } from "next-intl/server";
import { hasLocale } from "next-intl";
import { Inter } from "next/font/google";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ThemeProvider } from "@/components/theme-provider";
import { ThemeColorSync } from "@/components/theme-color-sync";
import { ServiceWorkerRegistration } from "@/components/pwa/service-worker-registration";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppClerkProvider } from "@/components/providers/app-clerk-provider";
import { MessagesProvider } from "@/components/providers/messages-provider";
import { QueryProvider } from "@/components/providers/query-provider";
import { routing, type Locale } from "@/i18n/routing";
import { cn } from "@/lib/utils";
import "../globals.css";

/** Cyrillic is not optional: without it every Bulgarian glyph silently falls back to the system font. */
const inter = Inter({
  subsets: ["latin", "cyrillic"],
  variable: "--font-sans",
});

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = await getTranslations({
    locale: locale as Locale,
    namespace: "Metadata",
  });

  return {
    title: t("title"),
    description: t("description"),
    manifest: "/manifest.webmanifest",
    appleWebApp: {
      capable: true,
      // Opaque: iOS then keeps the app out of the notch and home indicator.
      statusBarStyle: "default",
      title: t("title"),
    },
    icons: {
      icon: [
        { url: "/favicon.ico", sizes: "any" },
        {
          url: "/icons/icon-192x192.png",
          sizes: "192x192",
          type: "image/png",
        },
        {
          url: "/icons/icon-512x512.png",
          sizes: "512x512",
          type: "image/png",
        },
      ],
      apple: "/apple-touch-icon.png",
    },
  };
}

export function generateViewport() {
  return {
    // Not media-scoped: `prefers-color-scheme` follows the OS, not next-themes. ThemeColorSync owns this after mount.
    themeColor: "#ffffff",
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;

  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  return (
    <html
      lang={locale}
      className={cn("antialiased", "font-sans", inter.variable)}
      suppressHydrationWarning
    >
      <body className="flex flex-col font-sans">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <AppClerkProvider locale={locale}>
            <MessagesProvider locale={locale}>
              <ThemeColorSync />
              <ServiceWorkerRegistration />
              <QueryProvider>
                <TooltipProvider>
                  {/* `print:contents` drops the box so h-dvh/overflow-hidden cannot clip a print job to one viewport. */}
                  <div className="flex h-dvh flex-col overflow-hidden bg-background print:contents">
                    {children}
                  </div>
                  <Toaster position="bottom-right" />
                </TooltipProvider>
              </QueryProvider>
            </MessagesProvider>
          </AppClerkProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
