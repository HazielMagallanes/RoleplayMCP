import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { createDatabase } from "@roleplay/core";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { fileURLToPath } from "node:url";
import type { TestProject } from "vitest/node";

// Keep the image pinned to the same digest as the package-level Testcontainers suites.
const POSTGRES_IMAGE =
  "postgres:18-alpine@sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71";

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const container = await new PostgreSqlContainer(POSTGRES_IMAGE)
    .withDatabase("roleplay_template")
    .withUsername("roleplay")
    .withPassword("roleplay")
    .start();

  try {
    const template = createDatabase(container.getConnectionUri(), { max: 1 });
    const migrationsFolder = fileURLToPath(new URL("../../packages/core/drizzle", import.meta.url));
    try {
      await migrate(template.db, { migrationsFolder });
    } finally {
      await template.close();
    }

    const adminUrl = new URL(container.getConnectionUri());
    adminUrl.pathname = "/postgres";
    project.provide("testDatabaseAdminUrl", adminUrl.toString());
  } catch (error) {
    await container.stop();
    throw error;
  }

  return async () => {
    await container.stop();
  };
}
