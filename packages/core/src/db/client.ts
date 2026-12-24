import { sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.js";

export type Database = PostgresJsDatabase<typeof schema>;
export type Sql = ReturnType<typeof postgres>;

export interface DatabaseHandle {
  db: Database;
  sql: Sql;
  close: () => Promise<void>;
  check: () => Promise<void>;
}

export interface CreateDatabaseOptions {
  max?: number;
  idleTimeout?: number;
  connectTimeout?: number;
  statementTimeoutMs?: number;
  lockTimeoutMs?: number;
  /** Test/benchmark hook: called with each SQL statement executed by this client. */
  onQuery?: (query: string) => void;
}

export function createDatabase(
  connectionString: string,
  options: CreateDatabaseOptions = {},
): DatabaseHandle {
  const onQuery = options.onQuery;
  const client = postgres(connectionString, {
    max: options.max ?? 5,
    idle_timeout: options.idleTimeout ?? 20,
    connect_timeout: options.connectTimeout ?? 10,
    connection: {
      statement_timeout: options.statementTimeoutMs ?? 30_000,
      lock_timeout: options.lockTimeoutMs ?? 5_000,
    },
    onnotice: () => undefined,
    ...(onQuery ? { debug: (_connection: number, query: string) => onQuery(query) } : {}),
  });
  const db = drizzle(client, { schema });

  return {
    db,
    sql: client,
    close: async () => {
      await client.end({ timeout: 5 });
    },
    check: async () => {
      await db.execute(sql`select 1`);
    },
  };
}

export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type Executor = Database | Transaction;
