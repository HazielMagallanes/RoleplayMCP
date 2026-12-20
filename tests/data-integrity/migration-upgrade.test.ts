import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runMigrations } from "@roleplay/core/migrations";
import { createLogger } from "@roleplay/core";
import { describe, expect, it } from "vitest";
import { withScratchDatabase } from "../support/database.js";

const sourceMigrations = fileURLToPath(new URL("../../packages/core/drizzle", import.meta.url));
const fullMigrations = sourceMigrations;

interface JournalEntry {
  idx: number;
  tag: string;
}

async function migrationsThrough(index: number): Promise<string> {
  const target = await mkdtemp(join(tmpdir(), "roleplay-upgrade-migrations-"));
  await mkdir(join(target, "meta"), { recursive: true });
  const journal = JSON.parse(
    await readFile(join(sourceMigrations, "meta", "_journal.json"), "utf8"),
  ) as {
    entries: JournalEntry[];
  };
  const entries = journal.entries.filter((entry) => entry.idx <= index);
  for (const entry of entries) {
    await copyFile(join(sourceMigrations, `${entry.tag}.sql`), join(target, `${entry.tag}.sql`));
  }
  await writeFile(join(target, "meta", "_journal.json"), JSON.stringify({ ...journal, entries }));
  return target;
}

describe("database upgrade migrations", () => {
  it("preserves pre-0.1.1 data while backfilling PC image guards and adding new columns", async () => {
    const partialMigrations = await migrationsThrough(10);
    const logger = createLogger("silent", 1);
    try {
      await withScratchDatabase(async (database) => {
        await runMigrations({
          databaseUrl: database.connectionString,
          migrationsFolder: partialMigrations,
          logger,
        });
        const campaignId = "00000000-0000-4000-8000-0000000000c1";
        const pcId = "00000000-0000-4000-8000-0000000000c2";
        const npcId = "00000000-0000-4000-8000-0000000000c3";
        await database.handle.sql`
          insert into campaigns (id, name, slug, theme)
          values (${campaignId}, 'Legacy Crown', 'legacy-crown', '{}'::jsonb)
        `;
        await database.handle.sql`
          insert into characters (id, campaign_id, name, role, agent_images_blocked)
          values
            (${pcId}, ${campaignId}, 'Legacy PC', 'pc', false),
            (${npcId}, ${campaignId}, 'Legacy NPC', 'npc', false)
        `;

        await runMigrations({
          databaseUrl: database.connectionString,
          migrationsFolder: fullMigrations,
          logger,
        });

        const [campaign] = await database.handle.sql<
          { name: string; allow_any_image_host: boolean }[]
        >`select name, allow_any_image_host from campaigns where id = ${campaignId}`;
        expect(campaign).toEqual({ name: "Legacy Crown", allow_any_image_host: false });

        const characters = await database.handle.sql<
          { id: string; role: string; agent_images_blocked: boolean }[]
        >`select id, role, agent_images_blocked from characters where campaign_id = ${campaignId} order by name`;
        expect(characters).toEqual([
          { id: npcId, role: "npc", agent_images_blocked: false },
          { id: pcId, role: "pc", agent_images_blocked: true },
        ]);

        // Re-running is a no-op and must not reset the backfilled guard.
        await runMigrations({
          databaseUrl: database.connectionString,
          migrationsFolder: fullMigrations,
          logger,
        });
        const [pc] = await database.handle.sql<{ agent_images_blocked: boolean }[]>`
          select agent_images_blocked from characters where id = ${pcId}
        `;
        expect(pc?.agent_images_blocked).toBe(true);
      });
    } finally {
      await rm(partialMigrations, { recursive: true, force: true });
    }
  });
});
