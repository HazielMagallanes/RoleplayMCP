import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { fileURLToPath } from "node:url";
import { loadConfig, loadEnvFiles } from "../config.js";
import { createLogger } from "../logger.js";
import { createDatabase } from "./client.js";

loadEnvFiles();
const config = loadConfig();
const logger = createLogger(config.logLevel, 1);
const handle = createDatabase(config.databaseUrl, {
  max: 1,
  statementTimeoutMs: 120_000,
  lockTimeoutMs: 60_000,
});
const migrationsFolder =
  process.env.ROLEPLAY_MIGRATIONS_DIR ?? fileURLToPath(new URL("../../drizzle", import.meta.url));

const migrationLock = sql`select pg_advisory_lock(hashtext('roleplaymcp_migrations'))`;
const migrationUnlock = sql`select pg_advisory_unlock(hashtext('roleplaymcp_migrations'))`;

try {
  await handle.db.execute(migrationLock);
  try {
    await migrate(handle.db, { migrationsFolder });
    logger.info({ migrationsFolder }, "database migrations applied");
  } finally {
    await handle.db.execute(migrationUnlock);
  }
} catch (error) {
  logger.error({ err: error }, "database migration failed");
  process.exitCode = 1;
} finally {
  await handle.close();
}
