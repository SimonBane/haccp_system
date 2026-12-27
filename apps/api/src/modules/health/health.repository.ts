import { sql } from "drizzle-orm";
import type { DbClient } from "../../core/db/client.js";

export const healthRepository = {
  async ping(db: DbClient): Promise<void> {
    await db.execute(sql`SELECT 1`);
  },
};
