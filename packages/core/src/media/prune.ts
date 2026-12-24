import { pathToFileURL } from "node:url";
import { loadConfig, loadEnvFiles } from "../config.js";
import { createDatabase } from "../db/client.js";
import { createLogger, type Logger } from "../logger.js";
import { pruneOrphanedMedia } from "../services/media.js";
import { LocalMediaStore } from "./store.js";

export interface RunMediaPruneOptions {
  databaseUrl: string;
  mediaDir: string;
  logger: Logger;
  graceMs?: number;
}

export async function runMediaPrune(options: RunMediaPruneOptions): Promise<number> {
  const database = createDatabase(options.databaseUrl, { max: 1 });
  try {
    const store = new LocalMediaStore(options.mediaDir);
    const removed = await pruneOrphanedMedia(
      database.db,
      store,
      options.graceMs === undefined ? {} : { graceMs: options.graceMs },
    );
    options.logger.info({ removed }, "orphaned media pruned");
    return removed;
  } finally {
    await database.close();
  }
}

function isMainModule(): boolean {
  return process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
}

/* v8 ignore start -- Process-only CLI wiring; exercised by process-scripts.test.ts. */
if (isMainModule()) {
  loadEnvFiles();
  const config = loadConfig();
  const logger = createLogger(config.logLevel, 1);
  try {
    await runMediaPrune({
      databaseUrl: config.databaseUrl,
      mediaDir: config.mediaDir,
      logger,
    });
  } catch (error) {
    logger.error({ err: error }, "media prune failed");
    process.exitCode = 1;
  }
}
/* v8 ignore stop */
