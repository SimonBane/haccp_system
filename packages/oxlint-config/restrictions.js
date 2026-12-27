/** `no-restricted-syntax` entries shared by the workspaces; later overrides replace the rule, so spread them. */

export const timeZoneRestrictions = [
  {
    selector:
      "MemberExpression[object.object.name='Temporal'][object.property.name='Now'][property.name!='instant']",
    message:
      "Reads the machine's time zone, which is UTC on Vercel. Use currentInstant() with zonedDateString() or zonedTimeString() from @haccp/shared.",
  },
  {
    selector:
      "CallExpression[callee.property.name=/^toLocale(Date|Time)?String$/]",
    message:
      "Formats in the machine's time zone. Use Intl.DateTimeFormat with a timeZone.",
  },
  {
    selector:
      "NewExpression[callee.object.name='Intl'][callee.property.name='DateTimeFormat']:not(:has(Property[key.name='timeZone']))",
    message:
      "Pass timeZone: the organization's zone for an instant, or UTC for a calendar date.",
  },
];

const USE_TEMPORAL =
  "Use Temporal: currentInstant() and the helpers in @haccp/shared.";

/** `Date` as a value and as a type, tests included. */
export const noDate = { name: "Date", message: USE_TEMPORAL };
export const noDateRules = {
  "no-restricted-globals": ["error", noDate],
  "typescript/no-restricted-types": [
    "error",
    { types: { Date: { message: USE_TEMPORAL } } },
  ],
};
