import { fileURLToPath } from "node:url";

/** Tests read workspace packages from source, so a stale dist can neither fail nor pass one. */
export const sourceConditions = {
  ssr: {
    resolve: {
      // Setting this replaces Vite's server defaults, so they are repeated.
      conditions: ["@haccp/source", "module", "node", "development|production"],
    },
  },
};

export const temporalEquality = fileURLToPath(
  new URL("./temporal-equality.js", import.meta.url),
);
