import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import tseslint from "typescript-eslint";
import { timeZoneRestrictions } from "@haccp/eslint-config/restrictions";

const NATIVE_CONTROLS = "/^(button|input|textarea|select|dialog)$/";

const TRANSLATE =
  "Add the text to messages/en.json and messages/bg.json and read it with useTranslations.";

const appRestrictions = [
  ...timeZoneRestrictions,
  {
    selector: `JSXOpeningElement[name.name=${NATIVE_CONTROLS}]`,
    message:
      "Compose from @/components/ui/*. Missing one? Run `pnpm dlx shadcn@latest add <component>` in apps/web.",
  },
  {
    selector: "JSXText[value=/[A-Za-z\\u0400-\\u04FF]{2}/]",
    message: TRANSLATE,
  },
  {
    selector:
      "JSXOpeningElement:not([name.name='Image']) > JSXAttribute[name.name=/^(alt|aria-label|label|placeholder|title)$/] > Literal[value=/[A-Za-z\\u0400-\\u04FF]{2}/]",
    message: TRANSLATE,
  },
  {
    selector: "Property[key.name='queryKey'] > ArrayExpression",
    message:
      "Add the key to src/lib/api/query-keys.ts, scoped by location or organization.",
  },
  {
    selector:
      ":matches(LogicalExpression > .right, ConditionalExpression > .consequent) > JSXOpeningElement[name.name=/(Dialog|Sheet)$/]",
    message:
      "Keep it mounted and toggle `open`: unmounting cuts the exit animation.",
  },
];

const roundingRestriction = {
  selector:
    ":matches(Literal[value=/(^|[\\s:])rounded(-[a-z]+)?-([234]xl|\\[\\d)/], TemplateElement[value.raw=/(^|[\\s:])rounded(-[a-z]+)?-([234]xl|\\[\\d)/])",
  message:
    "Use the shared steps: rounded-md for controls, menus, popovers and tables, rounded-lg for blocks inside a surface, rounded-xl for cards, lists and dialogs.",
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true },
    },
    rules: {
      // React ignores a handler's returned promise, so async handlers must catch their own errors.
      "@typescript-eslint/no-misused-promises": [
        "error",
        { checksVoidReturn: { attributes: false } },
      ],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/**/*.test.{ts,tsx}", "src/components/ui/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...appRestrictions,
        roundingRestriction,
      ],
    },
  },
  {
    // The marketing page keeps its own larger corners.
    files: ["src/features/landing/**/*.{ts,tsx}"],
    ignores: ["src/**/*.test.{ts,tsx}"],
    rules: { "no-restricted-syntax": ["error", ...appRestrictions] },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/api/**"],
    rules: {
      "no-restricted-globals": [
        "error",
        {
          name: "fetch",
          message:
            "Use useAuthenticatedFetch (client) or src/lib/api/server.ts: they add the Clerk token and parse the response.",
        },
      ],
    },
  },
  {
    files: ["src/components/ui/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/features/*", "@/lib/api/*"],
              message: "UI primitives hold no feature or data-fetching code.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/features/**/index.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "Program",
          message: "No feature barrels: import the file through its @/ path.",
        },
      ],
    },
  },
  {
    files: ["src/app/[[]locale[]]/**/page.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...appRestrictions,
        roundingRestriction,
        {
          selector:
            "Program:not(:has(CallExpression[callee.name='setRequestLocale']))",
          message:
            "Call setRequestLocale(locale) before rendering, or the page opts out of static rendering.",
        },
      ],
    },
  },
  {
    // Upstream shadcn chart: Recharts types its tooltip payloads as `any`.
    files: ["src/components/ui/chart.tsx"],
    rules: {
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/restrict-template-expressions": "off",
    },
  },
  {
    files: [tseslint.globs.js],
    extends: [tseslint.configs.disableTypeChecked],
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);

export default eslintConfig;
