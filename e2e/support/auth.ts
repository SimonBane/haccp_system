import { clerk } from "@clerk/testing/playwright";
import type { Page } from "@playwright/test";
import { clerkEmails, LOCALE_PREFIX } from "./env.js";

export async function signIn(page: Page, role: keyof typeof clerkEmails) {
  // An unprotected page that loads Clerk but renders no Clerk component: signing in
  // from /sign-in fails silently, because the mounted <SignIn> owns the flow.
  await page.goto(`${LOCALE_PREFIX}/forbidden`);
  await clerk.signIn({ page, emailAddress: clerkEmails[role]() });
}
