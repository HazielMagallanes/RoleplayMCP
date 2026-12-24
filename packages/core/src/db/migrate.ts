import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadConfig, loadEnvFiles } from "../config.js";
import { createLogger, type Logger } from "../logger.js";
import { createDatabase } from "./client.js";

const migrationLock = sql`select pg_advisory_lock(hashtext('roleplaymcp_migrations'))`;
const migrationUnlock = sql`select pg_advisory_unlock(hashtext('roleplaymcp_migrations'))`;

export interface RunMigrationsOptions {
  databaseUrl: string;
  migrationsFolder: string;
  logger: Logger;
}

export async function runMigrations(options: RunMigrationsOptions): Promise<void> {
  const handle = createDatabase(options.databaseUrl, {
    max: 1,
    statementTimeoutMs: 120_000,
    lockTimeoutMs: 60_000,
  });
  try {
    await handle.db.execute(migrationLock);
    try {
      await migrate(handle.db, { migrationsFolder: options.migrationsFolder });
      options.logger.info(
        { migrationsFolder: options.migrationsFolder },
        "database migrations applied",
      );
    } finally {
      await handle.db.execute(migrationUnlock);
    }
  } finally {
    await handle.close();
  }
}

/* v8 ignore start -- Process-only CLI wiring; exercised by process-scripts.test.ts. */
function isMainModule(): boolean {
  const entry = process.argv[1];
  return (
    entry !== undefined &&
    /(?:^|[\\/])migrate\.(?:ts|js)$/.test(entry) &&
    import.meta.url === pathToFileURL(entry).href
  );
}

if (isMainModule()) {
  loadEnvFiles();
  const config = loadConfig();
  const logger = createLogger(config.logLevel, 1);
  const migrationsFolder =
    process.env.ROLEPLAY_MIGRATIONS_DIR ?? fileURLToPath(new URL("../../drizzle", import.meta.url));
  try {
    await runMigrations({ databaseUrl: config.databaseUrl, migrationsFolder, logger });
  } catch (error) {
    logger.error({ err: error }, "database migration failed");
    process.exitCode = 1;
  }
}
/* v8 ignore stop */
