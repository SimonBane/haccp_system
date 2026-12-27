import pino from "pino";
import { env } from "../env.js";
import { withoutQueryValues } from "./db-errors.js";

export const logger = pino({
  level: env.NODE_ENV === "production" ? "info" : "debug",
  serializers: {
    err: (error: Error) =>
      pino.stdSerializers.err(withoutQueryValues(error) as Error),
  },
  ...(env.NODE_ENV !== "production"
    ? {
        transport: {
          target: "pino-pretty",
          options: {
            colorize: true,
            translateTime: "SYS:standard",
          },
        },
      }
    : {}),
});
