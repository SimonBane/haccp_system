import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, describe, expect, it, vi } from "vitest";
import { settleBackground } from "../../src/core/background.js";
import {
  afterCommit,
  transactionWithEffects,
  type EffectTransaction,
} from "../../src/core/db/after-commit.js";
import { db, type DbTransaction } from "../../src/core/db/client.js";
import { users } from "../../src/core/db/schema/index.js";
import { InternalError } from "../../src/core/errors/app-errors.js";
import { TEST_DATABASE_URL } from "./harness/test-env.js";

// Its own client, so it can't share the transaction's connection.
const otherClient = postgres(TEST_DATABASE_URL, { max: 1 });
const otherDb = drizzle(otherClient);

/** For work with nothing to await. */
const commit = <T>(work: (tx: EffectTransaction) => T) =>
  transactionWithEffects(db, (tx) => Promise.resolve(work(tx)));

describe("transactionWithEffects", () => {
  afterAll(async () => {
    await otherClient.end();
  });

  const addUser = (tx: DbTransaction) =>
    tx.insert(users).values({
      firstName: "Ada",
      lastName: "Commit",
      email: "ada@after.test",
    });

  const emailsSeenElsewhere = async () => {
    const rows = await otherDb.select({ email: users.email }).from(users);
    return rows.map((row) => row.email);
  };

  it("runs tasks only once the rows are visible to another connection", async () => {
    let seen: (string | null)[] | undefined;

    await transactionWithEffects(db, async (tx) => {
      await addUser(tx);
      afterCommit(tx, "read-elsewhere", async () => {
        seen = await emailsSeenElsewhere();
      });

      expect(await emailsSeenElsewhere()).toEqual([]);
      expect(seen).toBeUndefined();
    });
    await settleBackground();

    expect(seen).toEqual(["ada@after.test"]);
  });

  it("runs nothing when the transaction fails, and rethrows", async () => {
    const task = vi.fn(async () => {});

    await expect(
      transactionWithEffects(db, async (tx) => {
        await addUser(tx);
        afterCommit(tx, "never", task);
        throw new Error("the feature failed");
      }),
    ).rejects.toThrow("the feature failed");
    await settleBackground();

    expect(task).not.toHaveBeenCalled();
    expect(await emailsSeenElsewhere()).toEqual([]);
  });

  it("returns the transaction's result without waiting for the tasks", async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let finished = false;

    const result = await commit((tx) => {
      afterCommit(tx, "slow", async () => {
        await held;
        finished = true;
      });
      return "saved";
    });

    expect(result).toBe("saved");
    expect(finished).toBe(false);

    release();
    await settleBackground();
    expect(finished).toBe(true);
  });

  it("starts each task on its own, whatever the others do", async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const last = vi.fn(async () => {});

    await commit((tx) => {
      afterCommit(tx, "stuck", () => held);
      afterCommit(tx, "broken", () => {
        throw new Error("broke at once");
      });
      afterCommit(tx, "last", last);
    });

    expect(last).toHaveBeenCalledOnce();
    release();
    await settleBackground();
  });

  it("refuses a task once the transaction has ended", async () => {
    const task = vi.fn(async () => {});
    const ended = await commit((tx) => tx);

    expect(() => afterCommit(ended, "late", task)).toThrow(InternalError);
    await settleBackground();
    expect(task).not.toHaveBeenCalled();
  });

  it("refuses a task on a transaction it didn't open", async () => {
    await db.transaction((tx) => {
      expect(() =>
        afterCommit(tx as EffectTransaction, "stray", async () => {}),
      ).toThrow(InternalError);
      return Promise.resolve();
    });
  });

  // The typecheck is the test: never called.
  it("has no way to take a plain transaction", () => {
    const calls = (tx: DbTransaction) =>
      // @ts-expect-error nothing would ever run the task
      afterCommit(tx, "stray", async () => {});
    expect(calls).toBeTypeOf("function");
  });
});
