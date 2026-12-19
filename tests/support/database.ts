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

/** A second independent connection for tests that overlap real transactions. */
export function openSecondConnection(connectionString: string): DatabaseHandle {
  return createDatabase(connectionString, { max: 5 });
}
