import { copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
        const appliedBefore = await database.handle.sql<{ count: string }[]>`
          select count(*)::text as count from drizzle.__drizzle_migrations
        `;
        expect(appliedBefore[0]?.count).toBe("11");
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
          { name: string; allow_any_image_host: boolean; image_allowed_hosts: string[] }[]
        >`select name, allow_any_image_host, image_allowed_hosts from campaigns where id = ${campaignId}`;
        expect(campaign).toEqual({
          name: "Legacy Crown",
          allow_any_image_host: false,
          image_allowed_hosts: [],
        });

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

  it.each([0, 5, 11])(
    "upgrades cleanly from migration prefix %i to the current schema",
    async (prefix) => {
      const partialMigrations = await migrationsThrough(prefix);
      const logger = createLogger("silent", 1);
      try {
        await withScratchDatabase(async (database) => {
          await runMigrations({
            databaseUrl: database.connectionString,
            migrationsFolder: partialMigrations,
            logger,
          });
          await runMigrations({
            databaseUrl: database.connectionString,
            migrationsFolder: fullMigrations,
            logger,
          });
          const [columns] = await database.handle.sql<{ count: string }[]>`
            select count(*)::text as count from information_schema.columns
            where table_name = 'campaigns'
              and column_name in ('allow_any_image_host', 'image_allowed_hosts')
          `;
          expect(columns?.count).toBe("2");
          const [triggers] = await database.handle.sql<{ count: string }[]>`
            select count(*)::text as count from pg_trigger
            where tgname like 'roleplay_campaign_integrity_%'
          `;
          expect(Number(triggers?.count)).toBeGreaterThanOrEqual(9);
        });
      } finally {
        await rm(partialMigrations, { recursive: true, force: true });
      }
    },
  );

  it("widens stat columns to bigint without losing existing values", async () => {
    const partialMigrations = await migrationsThrough(13);
    const logger = createLogger("silent", 1);
    try {
      await withScratchDatabase(async (database) => {
        await runMigrations({
          databaseUrl: database.connectionString,
          migrationsFolder: partialMigrations,
          logger,
        });
        const campaignId = "00000000-0000-4000-8000-0000000000e1";
        const characterId = "00000000-0000-4000-8000-0000000000e2";
        const statId = "00000000-0000-4000-8000-0000000000e3";
        await database.handle.sql`
          insert into campaigns (id, name, slug, theme)
          values (${campaignId}, 'Legacy Stats', 'legacy-stats', '{}'::jsonb)
        `;
        await database.handle.sql`
          insert into characters (id, campaign_id, name, role)
          values (${characterId}, ${campaignId}, 'Legacy Hero', 'pc')
        `;
        await database.handle.sql`
          insert into stat_definitions (id, campaign_id, key, name, min_value, max_value, default_value)
          values (${statId}, ${campaignId}, 'hp', 'Health', 0, 20, 20)
        `;
        await database.handle.sql`
          insert into character_stats (character_id, stat_id, value, max_value)
          values (${characterId}, ${statId}, 17, 20)
        `;

        await runMigrations({
          databaseUrl: database.connectionString,
          migrationsFolder: fullMigrations,
          logger,
        });

        const columns = await database.handle.sql<
          { table_name: string; column_name: string; data_type: string }[]
        >`
          select table_name, column_name, data_type
          from information_schema.columns
          where (table_name = 'stat_definitions' and column_name in ('min_value', 'max_value', 'default_value'))
             or (table_name = 'character_stats' and column_name in ('value', 'max_value'))
          order by table_name, column_name
        `;
        expect(columns).toHaveLength(5);
        expect(columns.every((column) => column.data_type === "bigint")).toBe(true);
        const [stat] = await database.handle.sql<{ value: string; max_value: string }[]>`
          select value::text, max_value::text from character_stats
          where character_id = ${characterId} and stat_id = ${statId}
        `;
        expect(stat).toEqual({ value: "17", max_value: "20" });
      });
    } finally {
      await rm(partialMigrations, { recursive: true, force: true });
    }
  });

  it("rolls back a failed migration without losing data or advance the journal", async () => {
    const partialMigrations = await migrationsThrough(10);
    const failingMigrations = await mkdtemp(join(tmpdir(), "roleplay-failing-migrations-"));
    const logger = createLogger("silent", 1);
    try {
      await cp(partialMigrations, failingMigrations, { recursive: true });
      const journalPath = join(failingMigrations, "meta", "_journal.json");
      const journal = JSON.parse(await readFile(journalPath, "utf8")) as {
        entries: (JournalEntry & { version: string; when: number; breakpoints: boolean })[];
      };
      const last = journal.entries.at(-1);
      if (!last) throw new Error("migration journal is empty");
      const tag = "0011_fail_after_partial";
      journal.entries.push({
        idx: last.idx + 1,
        version: "7",
        when: last.when + 10_000,
        tag,
        breakpoints: true,
      });
      await writeFile(
        join(failingMigrations, `${tag}.sql`),
        [
          'CREATE TABLE "should_rollback" ("id" integer);',
          'ALTER TABLE "missing_table" ADD COLUMN "x" integer;',
        ].join("\n"),
      );
      await writeFile(journalPath, JSON.stringify(journal));

      await withScratchDatabase(async (database) => {
        await runMigrations({
          databaseUrl: database.connectionString,
          migrationsFolder: partialMigrations,
          logger,
        });
        const campaignId = "00000000-0000-4000-8000-0000000000d1";
        await database.handle.sql`
          insert into campaigns (id, name, slug, theme)
          values (${campaignId}, 'Pre-failure Crown', 'pre-failure-crown', '{}'::jsonb)
        `;

        await expect(
          runMigrations({
            databaseUrl: database.connectionString,
            migrationsFolder: failingMigrations,
            logger,
          }),
        ).rejects.toThrow();

        const [table] = await database.handle.sql<{ name: string | null }[]>`
          select to_regclass('public.should_rollback')::text as name
        `;
        expect(table?.name).toBeNull();
        const applied = await database.handle.sql<{ count: string }[]>`
          select count(*)::text as count from drizzle.__drizzle_migrations
        `;
        expect(applied[0]?.count).toBe("11");
        const [campaign] = await database.handle.sql<{ name: string }[]>`
          select name from campaigns where id = ${campaignId}
        `;
        expect(campaign?.name).toBe("Pre-failure Crown");

        // The official next migration can still be applied after the failed attempt.
        await runMigrations({
          databaseUrl: database.connectionString,
          migrationsFolder: fullMigrations,
          logger,
        });
        const [upgraded] = await database.handle.sql<{ allow_any_image_host: boolean }[]>`
          select allow_any_image_host from campaigns where id = ${campaignId}
        `;
        expect(upgraded?.allow_any_image_host).toBe(false);
      });
    } finally {
      await rm(partialMigrations, { recursive: true, force: true });
      await rm(failingMigrations, { recursive: true, force: true });
    }
  });
});
