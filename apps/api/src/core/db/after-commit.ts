import { runInBackground } from "../background.js";
import { InternalError } from "../errors/app-errors.js";
import type { Db, DbTransaction } from "./client.js";

declare const afterCommitBrand: unique symbol;

/** Only transactionWithEffects creates one, so forgetting the wrapper is a type error. */
export type EffectTransaction = DbTransaction & {
  readonly [afterCommitBrand]: true;
};

type Effect = { name: string; task: () => Promise<void> };

const pending = new WeakMap<DbTransaction, Effect[]>();

/** A transaction whose afterCommit tasks start once it has committed. */
export async function transactionWithEffects<T>(
  db: Db,
  work: (tx: EffectTransaction) => Promise<T>,
): Promise<T> {
  const effects: Effect[] = [];

  const result = await db.transaction(async (tx) => {
    pending.set(tx, effects);
    try {
      return await work(tx as EffectTransaction);
    } finally {
      pending.delete(tx);
    }
  });

  for (const { name, task } of effects) runInBackground(name, task);
  return result;
}

export function afterCommit(
  tx: EffectTransaction,
  name: string,
  task: () => Promise<void>,
): void {
  const effects = pending.get(tx);
  if (!effects) {
    throw new InternalError(
      `afterCommit("${name}") needs a running transactionWithEffects`,
    );
  }
  effects.push({ name, task });
}
