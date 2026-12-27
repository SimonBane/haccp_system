import config from "@haccp/oxlint-config/node";
import { timeZoneRestrictions } from "@haccp/oxlint-config/restrictions";

const TESTS = ["src/**/*.test.ts", "tests/**"];

const moduleRestrictions = [
  ...timeZoneRestrictions,
  {
    selector:
      "CallExpression[callee.object.name='c'][callee.property.name='get']",
    message:
      "Read request state through src/lib/context.ts: its getters throw when the middleware that sets the value did not run.",
  },
  {
    selector: "ThrowStatement > NewExpression[callee.name='Error']",
    message:
      "Throw an AppError subclass from core/errors/app-errors.ts, or the client gets an opaque 500.",
  },
];

/** The layer order is routes → service → repository → db; each entry bans what a layer must not reach. */
const layer = (files, patterns) => ({
  files,
  excludeFiles: TESTS,
  rules: {
    "no-restricted-imports": ["error", { patterns }],
  },
});

const DRIZZLE = ["drizzle-orm", "drizzle-orm/**"];
const SCHEMA = ["**/core/db/schema/*"];
const SQL_MESSAGE = "SQL belongs in the module's repository.";

export default {
  ...config,
  overrides: [
    ...config.overrides,
    {
      files: ["src/**/*.ts"],
      excludeFiles: TESTS,
      rules: {
        "eslint-js/no-restricted-syntax": ["error", ...timeZoneRestrictions],
      },
    },
    {
      files: ["src/modules/**/*.ts"],
      excludeFiles: TESTS,
      rules: {
        "eslint-js/no-restricted-syntax": ["error", ...moduleRestrictions],
      },
    },
    layer(
      ["src/modules/**/*.service.ts", "src/modules/**/*.mapper.ts"],
      [
        { group: DRIZZLE, allowTypeImports: true, message: SQL_MESSAGE },
        {
          group: SCHEMA,
          allowTypeImports: true,
          // Enum-like constants live beside their table; the tables themselves are camelCase.
          allowImportNamePattern: "^[A-Z][A-Z_]+$",
          message: SQL_MESSAGE,
        },
        {
          group: ["hono", "hono/**", "@hono/**"],
          message: "HTTP belongs in the module's routes.",
        },
      ],
    ),
    layer(
      ["src/modules/**/*.routes.ts"],
      [
        {
          group: [
            ...DRIZZLE,
            ...SCHEMA,
            "**/*.repository.js",
            "**/core/db/client.js",
          ],
          message:
            "Routes parse input and call the service, never the database.",
        },
      ],
    ),
    layer(
      ["src/modules/**/*.repository.ts"],
      [
        {
          group: [
            "hono",
            "hono/**",
            "@hono/**",
            "**/core/errors/app-errors.js",
          ],
          message:
            "A repository returns rows or null; the service decides what a miss means.",
        },
      ],
    ),
  ],
};
