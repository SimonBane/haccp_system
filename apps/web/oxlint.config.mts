import config, { typescriptRules } from "@haccp/oxlint-config/base";
import {
  noDate,
  timeZoneRestrictions,
} from "@haccp/oxlint-config/restrictions";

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

const frameworkRules = {
  "nextjs/google-font-display": "warn",
  "nextjs/google-font-preconnect": "warn",
  "nextjs/next-script-for-ga": "warn",
  "nextjs/no-async-client-component": "warn",
  "nextjs/no-before-interactive-script-outside-document": "warn",
  "nextjs/no-css-tags": "warn",
  "nextjs/no-head-element": "warn",
  "nextjs/no-html-link-for-pages": "error",
  "nextjs/no-img-element": "warn",
  "nextjs/no-page-custom-font": "warn",
  "nextjs/no-styled-jsx-in-document": "warn",
  "nextjs/no-sync-scripts": "error",
  "nextjs/no-title-in-document-head": "warn",
  "nextjs/no-typos": "warn",
  "nextjs/no-unwanted-polyfillio": "warn",
  "nextjs/inline-script-id": "error",
  "nextjs/no-assign-module-variable": "error",
  "nextjs/no-document-import-in-page": "error",
  "nextjs/no-duplicate-head": "error",
  "nextjs/no-head-import-in-document": "error",
  "nextjs/no-script-component-in-head": "error",
  "react/display-name": "error",
  "react/jsx-key": "error",
  "react/jsx-no-comment-textnodes": "error",
  "react/jsx-no-duplicate-props": "error",
  "react/jsx-no-undef": "error",
  "react/no-children-prop": "error",
  "react/no-danger-with-children": "error",
  "react/no-direct-mutation-state": "error",
  "react/no-find-dom-node": "error",
  "react/no-is-mounted": "error",
  "react/no-render-return-value": "error",
  "react/no-string-refs": "error",
  "react/no-unescaped-entities": "error",
  "import/no-anonymous-default-export": "warn",
  "jsx-a11y/alt-text": [
    "warn",
    {
      elements: ["img"],
      img: ["Image"],
    },
  ],
  "jsx-a11y/aria-props": "warn",
  "jsx-a11y/aria-proptypes": "warn",
  "jsx-a11y/aria-unsupported-elements": "warn",
  "jsx-a11y/role-has-required-aria-props": "warn",
  "jsx-a11y/role-supports-aria-props": "warn",
  "react/rules-of-hooks": "error",
  "react/exhaustive-deps": "warn",
  "react/static-components": "error",
  "react/use-memo": "error",
  "react/preserve-manual-memoization": "error",
  "react/incompatible-library": "warn",
  "react/immutability": "error",
  "react/globals": "error",
  "react/refs": "error",
  "react/set-state-in-effect": "error",
  "react/error-boundaries": "error",
  "react/purity": "error",
  "react/set-state-in-render": "error",
  "react/todo": "error",
  "react/unsupported-syntax": "error",
};

export default {
  ...config,
  plugins: ["typescript", "react", "nextjs", "import", "jsx-a11y"],
  env: { builtin: true, browser: true, node: true },
  ignorePatterns: [
    ...config.ignorePatterns,
    "out/**",
    "build/**",
    "next-env.d.ts",
  ],
  rules: {
    ...typescriptRules,
    ...frameworkRules,
    // React ignores a handler's returned promise, so async handlers must catch their own errors.
    "typescript/no-misused-promises": [
      "error",
      { checksVoidReturn: { attributes: false } },
    ],
  },
  overrides: [
    ...config.overrides,
    {
      files: ["src/**/*.{ts,tsx}"],
      excludeFiles: ["src/**/*.test.{ts,tsx}", "src/components/ui/**"],
      rules: {
        "eslint-js/no-restricted-syntax": [
          "error",
          ...appRestrictions,
          roundingRestriction,
        ],
      },
    },
    {
      // The marketing page keeps its own larger corners.
      files: ["src/features/landing/**/*.{ts,tsx}"],
      excludeFiles: ["src/**/*.test.{ts,tsx}"],
      rules: {
        "eslint-js/no-restricted-syntax": ["error", ...appRestrictions],
      },
    },
    {
      files: ["src/**/*.{ts,tsx}"],
      excludeFiles: ["src/lib/api/**"],
      rules: {
        "no-restricted-globals": [
          "error",
          noDate,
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
                group: ["@/features/**", "@/lib/api/**"],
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
        "eslint-js/no-restricted-syntax": [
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
        "eslint-js/no-restricted-syntax": [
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
      files: ["instrumentation-client.ts"],
      rules: {
        "eslint-js/no-restricted-syntax": [
          "error",
          {
            selector: "ImportNamespaceSpecifier",
            message:
              "Import by name: passing the whole SDK on ships its unused parts, about 100 KB, to every page.",
          },
        ],
      },
    },
  ],
};
