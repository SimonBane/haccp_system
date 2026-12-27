import { TEST_DATABASE_URL, TEST_REDIS_URL } from "../harness/test-env.js";
import { workerDatabaseUrl, workerRedisUrl } from "../harness/worker.js";

const worker = Number(process.env.VITEST_POOL_ID);
const databaseUrl = workerDatabaseUrl(TEST_DATABASE_URL, worker);

// src/env.ts parses at import, so this file must stay first in setupFiles.
process.env.DATABASE_URL = databaseUrl;
process.env.DIRECT_DATABASE_URL = databaseUrl;
process.env.REDIS_URL = workerRedisUrl(TEST_REDIS_URL, worker);
