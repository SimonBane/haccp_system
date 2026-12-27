import { DrizzleQueryError } from "drizzle-orm";
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { InternalError } from "../core/errors/app-errors.js";
import { isQueryTimeout, withoutQueryValues } from "./db-errors.js";

const SECRET = "Ivan\n    at secret (Petrov:1:1)";
const QUERY = "insert into users (email) values ($1)";

const refusal = (fields: Record<string, string>) =>
  Object.assign(new postgres.PostgresError(`refused "${SECRET}"`), {
    detail: `Key (email)=(${SECRET}) already exists.`,
    where: `unnamed portal parameter $1 = '${SECRET}'`,
    ...fields,
  });

/** Everything a logger or Sentry could read from it, causes included. */
function readable(error: unknown): string {
  if (!(error instanceof Error)) return JSON.stringify(error) ?? "";
  return [
    error.message,
    error.stack,
    JSON.stringify({ ...error, cause: undefined }),
    readable(error.cause),
  ].join("\n");
}

describe("withoutQueryValues", () => {
  it("keeps the statement, the database's code and names, and where it failed", () => {
    const safe = withoutQueryValues(
      new DrizzleQueryError(
        QUERY,
        [SECRET],
        refusal({
          code: "23505",
          table_name: "users",
          constraint_name: "users_email_unique",
        }),
      ),
    ) as Error;

    expect(safe.name).toBe("DrizzleQueryError");
    expect(safe.message).toBe(`Failed query: ${QUERY}`);
    expect(safe.stack).toContain("db-errors.test.ts");
    expect((safe.cause as Error).message).toBe(
      "Postgres error 23505, table_name users, constraint_name users_email_unique",
    );
    expect(readable(safe)).not.toMatch(/Ivan|Petrov/);
  });

  it("cleans an error Postgres raises outside a query, as at commit", () => {
    const safe = withoutQueryValues(refusal({ code: "23503" }));

    expect(readable(safe)).toContain("Postgres error 23503");
    expect(readable(safe)).not.toMatch(/Ivan|Petrov/);
  });

  it("cleans a failed query behind one of our own errors", () => {
    const safe = withoutQueryValues(
      Object.assign(new InternalError("Failed to save the record"), {
        cause: new DrizzleQueryError(QUERY, [SECRET], refusal({})),
      }),
    );

    expect(safe).toMatchObject({
      name: "InternalError",
      message: "Failed to save the record",
      statusCode: 500,
    });
    expect(readable(safe)).toContain(QUERY);
    expect(readable(safe)).not.toMatch(/Ivan|Petrov/);
  });

  it("keeps what the driver says about a timeout", () => {
    const timeout = Object.assign(new Error("The query did not finish"), {
      code: "QUERY_TIMEOUT",
    });
    const safe = withoutQueryValues(
      new DrizzleQueryError(QUERY, [SECRET], timeout),
    );

    expect(isQueryTimeout(safe)).toBe(true);
    expect(readable(safe)).toContain("The query did not finish");
    expect(readable(safe)).not.toMatch(/Ivan|Petrov/);
  });

  it.each([new Error("other", { cause: new Error("cause") }), "text", null])(
    "leaves anything else as it is: %s",
    (other) => {
      expect(withoutQueryValues(other)).toBe(other);
    },
  );
});
