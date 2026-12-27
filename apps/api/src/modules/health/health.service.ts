import type { Db } from "../../core/db/client.js";
import { withRedis } from "../../core/redis/client.js";
import { logger } from "../../lib/logger.js";
import { healthRepository } from "./health.repository.js";
import { currentInstant, instantToIso } from "@haccp/shared";

export const healthService = {
  async getHealth(db: Db) {
    await healthRepository.ping(db);

    let redis: "connected" | "disconnected" = "disconnected";

    try {
      await withRedis((client) => client.ping());
      redis = "connected";
    } catch (err) {
      logger.warn({ err }, "Redis health check failed");
    }

    return {
      status: "ok" as const,
      service: "haccp-api",
      timestamp: instantToIso(currentInstant()),
      database: "connected" as const,
      redis,
    };
  },
};
