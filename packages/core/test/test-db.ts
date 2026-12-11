import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { fileURLToPath } from "node:url";
import { createDatabase, type DatabaseHandle } from "../src/db/client.js";

export interface TestDatabase {
  handle: DatabaseHandle;
  container: StartedPostgreSqlContainer;
  connectionString: string;
  reset: () => Promise<void>;
  stop: () => Promise<void>;
}

export async function startTestDatabase(): Promise<TestDatabase> {
  const container = await new PostgreSqlContainer(
    "postgres:18-alpine@sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71",
  )
    .withDatabase("roleplay_test")
    .withUsername("roleplay")
    .withPassword("roleplay")
    .start();
  const connectionString = container.getConnectionUri();
  const handle = createDatabase(connectionString, { max: 5 });
  const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));
  await migrate(handle.db, { migrationsFolder });

  async function reset(): Promise<void> {
    await handle.db.execute(sql`
      truncate table
        event_factions,
        event_participants,
        inventory,
        character_skills,
        character_stats,
        faction_reputation,
        faction_members,
        faction_relations,
        relationships,
        events,
        characters,
        factions,
        stat_definitions,
        skills,
        items,
        world_sections,
        media,
        campaigns
      restart identity cascade
    `);
  }

  return {
    handle,
    container,
    connectionString,
    reset,
    stop: async () => {
      await handle.close();
      await container.stop();
    },
  };
}
