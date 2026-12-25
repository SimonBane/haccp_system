import { DrizzleQueryError } from "drizzle-orm";
import postgres from "postgres";
import { AppError, ConflictError } from "../core/errors/app-errors.js";

function isPostgresError(error: unknown, code: string): boolean {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === code
  ) {
    return true;
  }

  if (
    typeof error === "object" &&
    error !== null &&
    "cause" in error &&
    isPostgresError(error.cause, code)
  ) {
    return true;
  }

  return false;
}

export function isUniqueViolation(error: unknown): boolean {
  return isPostgresError(error, "23505");
}

function isForeignKeyViolation(error: unknown): boolean {
  return isPostgresError(error, "23503");
}

export function isQueryTimeout(error: unknown): boolean {
  return isPostgresError(error, "QUERY_TIMEOUT");
}

// Lost insert race: raw 23505 or a ConflictError a helper already translated. Recovery must check this, not isUniqueViolation alone.
export function isContention(error: unknown): boolean {
  return isUniqueViolation(error) || error instanceof ConflictError;
}

// Do not translate 23505 inside a helper whose caller recovers from contention — that hides the race.
export function mapDbMutationError(
  error: unknown,
  mapping: {
    unique?: () => AppError;
    foreignKey?: () => AppError;
  },
): never {
  if (mapping.unique && isUniqueViolation(error)) {
    throw mapping.unique();
  }

  if (mapping.foreignKey && isForeignKeyViolation(error)) {
    throw mapping.foreignKey();
  }

  throw error;
}

/** The parts of a Postgres error that name our schema; its message, detail and where quote values. */
const POSTGRES_NAMES = [
  "table_name",
  "column_name",
  "constraint_name",
  "routine",
] as const;

function describePostgresError(error: postgres.PostgresError): string {
  const names = POSTGRES_NAMES.filter((name) => error[name]).map(
    (name) => `${name} ${error[name]}`,
  );
  return [`Postgres error ${error.code}`, ...names].join(", ");
}

function rebuildError(
  error: Error,
  name: string,
  message: string,
  properties: object = {},
): Error {
  // A stack begins with the message, so only what follows it is kept.
  const stack = error.stack ?? "";
  const start = stack.indexOf(error.message);
  const frames = start < 0 ? "" : stack.slice(start + error.message.length);

  return Object.assign(new Error(message), properties, {
    name,
    stack: `${name}: ${message}${frames}`,
  });
}

/** For logs and Sentry: the same error, minus the query values that database errors quote. */
export function withoutQueryValues(error: unknown): unknown {
  if (!(error instanceof Error)) return error;
  if (error instanceof postgres.PostgresError) {
    return rebuildError(error, "PostgresError", describePostgresError(error));
  }

  const cause = withoutQueryValues(error.cause);
  if (error instanceof DrizzleQueryError) {
    const message = `Failed query: ${error.query}`;
    return rebuildError(error, "DrizzleQueryError", message, { cause });
  }

  return cause === error.cause
    ? error
    : rebuildError(error, error.name, error.message, { ...error, cause });
}
