import { loadConfig, loadEnvFiles } from "../config.js";
import { createDatabase } from "../db/client.js";
import { createLogger } from "../logger.js";
import { LocalMediaStore } from "./store.js";
import { pruneOrphanedMedia } from "../services/media.js";

loadEnvFiles();
const config = loadConfig();
const logger = createLogger(config.logLevel, 1);
const database = createDatabase(config.databaseUrl, { max: 1 });
const store = new LocalMediaStore(config.mediaDir);

try {
  const removed = await pruneOrphanedMedia(database.db, store);
  logger.info({ removed }, "orphaned media pruned");
} catch (error) {
  logger.error({ err: error }, "media prune failed");
  process.exitCode = 1;
} finally {
  await database.close();
}
