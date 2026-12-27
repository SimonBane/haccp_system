import { readFile } from "node:fs/promises";

export const dynamic = "force-static";

/** Loaded by the root layout, only on devices without Temporal. */
export async function GET(): Promise<Response> {
  const script = await readFile("node_modules/temporal-polyfill/global.js");
  return new Response(script, {
    headers: { "Content-Type": "text/javascript; charset=utf-8" },
  });
}
