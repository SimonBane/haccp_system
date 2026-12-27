import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "../../env.js";
import * as schema from "./schema/index.js";

const queryClient = postgres(env.DATABASE_URL, {
  prepare: false,
  max: process.env.VERCEL ? 1 : env.NODE_ENV === "production" ? 10 : 5,
  // Supavisor before 2.10 never answers pipelined queries in transaction mode.
  max_pipeline: 1,
  // Seconds, including the wait for a connection; without it a silent server hangs the request.
  query_timeout: 10,
});

export const db = drizzle(queryClient, { schema });
export type Db = typeof db;
export type DbTransaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type DbClient = Db | DbTransaction;

export async function closeDb(): Promise<void> {
  await queryClient.end();
}
