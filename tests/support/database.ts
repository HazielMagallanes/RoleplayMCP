import { createDatabase, type CreateDatabaseOptions, type DatabaseHandle } from "@roleplay/core";
import postgres from "postgres";
import { inject } from "vitest";

export interface SuiteDatabase {
  handle: DatabaseHandle;
  connectionString: string;
  reset: () => Promise<void>;
  close: () => Promise<void>;
}

function workerDatabaseName(): string {
  // Vitest uses fork workers here, so the pid identifies one isolated worker
  // that may run several files sequentially during the same test run.
  return `roleplay_test_${process.pid}`;
}

function databaseUrl(adminUrl: string, name: string): string {
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  return url.toString();
}

async function ensureWorkerDatabase(adminUrl: string, name: string): Promise<void> {
  const admin = postgres(adminUrl, { max: 1, onnotice: () => undefined });
  try {
    const existing = await admin<{ exists: boolean }[]>`
      select exists(select 1 from pg_database where datname = ${name}) as exists
    `;
    if (!existing[0]?.exists) {
      // The name is generated from the numeric worker pid, never user input.
      await admin.unsafe(`create database "${name}" template roleplay_template`);
    }
  } finally {
    await admin.end({ timeout: 5 });
  }
}

async function connectSuiteDatabase(
  adminUrl: string,
  name: string,
  options: CreateDatabaseOptions = {},
): Promise<SuiteDatabase> {
  const connectionString = databaseUrl(adminUrl, name);
  const handle = createDatabase(connectionString, { max: 5, ...options });

  let truncateStatement: string | undefined;

  async function reset(): Promise<void> {
    if (!truncateStatement) {
      const rows = await handle.sql<{ tablename: string }[]>`
        select tablename from pg_tables where schemaname = 'public' order by tablename
      `;
      const tables = rows.map((row) => `"${row.tablename.replaceAll('"', '""')}"`).join(", ");
      truncateStatement = tables ? `truncate table ${tables} restart identity cascade` : "select 1";
    }
    await handle.sql.unsafe(truncateStatement);
  }

  return {
    handle,
    connectionString,
    reset,
    close: async () => {
      await handle.close();
    },
  };
}

/**
 * Open the database owned by this Vitest worker. The schema comes from the
 * migrated template database, so files can run concurrently without paying for
 * a new container or migration pass per file.
 */
export async function openSuiteDatabase(
  options: CreateDatabaseOptions = {},
): Promise<SuiteDatabase> {
  const adminUrl = inject("testDatabaseAdminUrl");
  const name = workerDatabaseName();
  await ensureWorkerDatabase(adminUrl, name);
  return connectSuiteDatabase(adminUrl, name, options);
}

let scratchCounter = 0;

/**
 * Create an empty database for a test that must control its own migrations.
 * The database is always dropped, even when the test fails.
 */
export async function withScratchDatabase<T>(
  run: (database: SuiteDatabase) => Promise<T>,
): Promise<T> {
  const adminUrl = inject("testDatabaseAdminUrl");
  scratchCounter += 1;
  const name = `roleplay_scratch_${process.pid}_${scratchCounter}`;
  const admin = postgres(adminUrl, { max: 1, onnotice: () => undefined });
  await admin.unsafe(`create database "${name}"`);
  const database = await connectSuiteDatabase(adminUrl, name, { max: 3 });
  try {
    return await run(database);
  } finally {
    await database.close();
    await admin.unsafe(`drop database if exists "${name}" with (force)`);
    await admin.end({ timeout: 5 });
  }
}

/** A second independent connection for tests that overlap real transactions. */
export function openSecondConnection(connectionString: string): DatabaseHandle {
  return createDatabase(connectionString, { max: 5 });
}
