/** Apart from the schemas: the web proxy reads it, and must not load Zod. */
export const ORG_ROLE = {
  ADMIN: "org:admin",
  EMPLOYEE: "org:employee",
} as const;
