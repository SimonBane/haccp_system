import { clerkMiddleware } from "@clerk/nextjs/server";
import { getLocalizedPath } from "@haccp/shared";
import createIntlMiddleware from "next-intl/middleware";
import { NextResponse } from "next/server";
import { routing, splitLocalizedPath } from "./i18n/routing";
import { routeAccess } from "./lib/auth/route-access";

const intlMiddleware = createIntlMiddleware(routing);

// Decided here because the dashboard's placeholder is sent before a page knows who asks.
export default clerkMiddleware(async (auth, request) => {
  const response = intlMiddleware(request);
  if (response.headers.has("location")) return response;

  const { locale, path } = splitLocalizedPath(request.nextUrl.pathname);
  const access = routeAccess(path, await auth());
  if (access === "allow") return response;
  if (access === "sign-in") {
    // Adds the address to come back to.
    await auth.protect();
    return response;
  }
  return NextResponse.redirect(
    new URL(getLocalizedPath(locale, access), request.url),
  );
});

export const config = {
  matcher: [
    "/((?!monitoring|_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
    "/__clerk/:path*",
  ],
};
