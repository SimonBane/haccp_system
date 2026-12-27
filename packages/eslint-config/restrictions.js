/** `no-restricted-syntax` entries shared by the workspaces; later flat-config blocks replace the rule, so spread them. */

export const timeZoneRestrictions = [
  {
    selector:
      "CallExpression[callee.property.name=/^(get|set)(FullYear|Month|Date|Day|Hours|Minutes)$/]",
    message:
      "Reads the machine's time zone, which is UTC on Vercel. Use zonedParts(), zonedDateString() or addCalendarDays() from @haccp/shared.",
  },
  {
    selector:
      "CallExpression[callee.property.name=/^toLocale(Date|Time)String$/]",
    message:
      "Formats in the machine's time zone. Use Intl.DateTimeFormat with an explicit timeZone.",
  },
  {
    selector:
      "NewExpression[callee.object.name='Intl'][callee.property.name='DateTimeFormat']:not(:has(Property[key.name='timeZone']))",
    message:
      "Pass timeZone: the organization's zone for an instant, or UTC for a calendar date built with Date.UTC.",
  },
];
