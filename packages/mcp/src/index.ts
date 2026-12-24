import {
  LocalMediaStore,
  createDatabase,
  createLogger,
  loadConfig,
  loadEnvFiles,
  preparePackagedRuntime,
} from "@roleplay/core";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createRoleplayServer } from "./server.js";

loadEnvFiles();
if (process.env.ROLEPLAY_PACKAGED === "1") await preparePackagedRuntime();
const config = loadConfig();
const logger = createLogger(config.logLevel, 2);
const database = createDatabase(config.databaseUrl, { max: 5 });
const mediaStore = new LocalMediaStore(config.mediaDir);
const server = createRoleplayServer({
  db: database.db,
  config,
  logger,
  mediaStore,
});

const SHUTDOWN_TIMEOUT_MS = 10_000;
let shuttingDown = false;
async function shutdown(signal: string, exitCode = 0): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "shutting down roleplay mcp");
  try {
    await Promise.race([
      server.close(),
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, SHUTDOWN_TIMEOUT_MS);
        timer.unref?.();
      }),
    ]);
  } finally {
    try {
      await database.close();
    } catch (error) {
      logger.error({ err: error }, "database close failed");
    }
    process.exit(exitCode);
  }
}

process.on("SIGINT", () => void shutdown("SIGINT", 0));
process.on("SIGTERM", () => void shutdown("SIGTERM", 0));
process.on("uncaughtException", (error) => {
  logger.error({ err: error }, "uncaught exception");
  void shutdown("uncaughtException", 1);
});
process.on("unhandledRejection", (reason) => {
  logger.error({ err: reason }, "unhandled rejection");
  void shutdown("unhandledRejection", 1);
});

const transport = new StdioServerTransport();
await server.connect(transport);
logger.info(
  { defaultCampaign: config.defaultCampaign ?? null },
  "roleplay mcp connected over stdio",
);
