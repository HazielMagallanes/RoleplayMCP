import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runMigrations } from "@roleplay/core/migrations";
import { runMediaPrune } from "@roleplay/core/prune";
import { seedDemo } from "@roleplay/core/seed";
import { createLogger, listCampaigns, listEvents, media, type Database } from "@roleplay/core";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openSuiteDatabase, type SuiteDatabase } from "../support/database.js";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const tsxBin = join(repoRoot, "node_modules", ".bin", "tsx");
const migrationsFolder = join(repoRoot, "packages", "core", "drizzle");

let suite: SuiteDatabase;
let mediaDir: string;

beforeAll(async () => {
  suite = await openSuiteDatabase();
  mediaDir = await mkdtemp(join(tmpdir(), "roleplay-process-media-"));
});

afterAll(async () => {
  await suite.close();
  await rm(mediaDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await suite.reset();
});

function scriptEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    DATABASE_URL: suite.connectionString,
    ROLEPLAY_MEDIA_DIR: join(mediaDir, "media"),
    ROLEPLAY_IMPORT_DIR: join(mediaDir, "imports"),
    LOG_LEVEL: "info",
    ...extra,
  };
}

function runScript(script: string, extraEnv: Record<string, string> = {}) {
  const result = spawnSync(tsxBin, [script], {
    cwd: repoRoot,
    env: scriptEnv(extraEnv),
    encoding: "utf8",
    timeout: 30_000,
  });
  expect(result.error).toBeUndefined();
  return result;
}

async function insertOldOrphan(
  db: Database,
  suffix: string,
  ageMs = 2 * 60 * 60 * 1000,
): Promise<string> {
  const [row] = await db
    .insert(media)
    .values({
      sha256: suffix.repeat(64).slice(0, 64),
      storageKey: `portrait/aa/orphan-${suffix}`,
      kind: "portrait",
      origin: "upload",
      mimeType: "image/webp",
      width: 10,
      height: 10,
      byteSize: 100,
      variants: {},
      createdAt: new Date(Date.now() - ageMs),
    })
    .returning({ id: media.id });
  if (!row) throw new Error("orphan fixture was not inserted");
  return row.id;
}

describe("core process entrypoints", () => {
  it("runs migrations idempotently in-process and through the CLI", async () => {
    const logger = createLogger("silent", 1);
    await expect(
      runMigrations({ databaseUrl: suite.connectionString, migrationsFolder, logger }),
    ).resolves.toBeUndefined();
    await expect(
      runMigrations({ databaseUrl: suite.connectionString, migrationsFolder, logger }),
    ).resolves.toBeUndefined();

    const cli = runScript("packages/core/src/db/migrate.ts");
    expect(cli.status, cli.stderr).toBe(0);
    expect(cli.stdout + cli.stderr).toContain("database migrations applied");
  });

  it("seeds the demo once in-process and reports skip on the second CLI run", async () => {
    await expect(seedDemo(suite.connectionString)).resolves.toBe("the-ashen-crown");
    await expect(seedDemo(suite.connectionString)).resolves.toBeNull();

    const campaigns = await listCampaigns(suite.handle.db);
    expect(campaigns.map((campaign) => campaign.slug)).toContain("the-ashen-crown");
    const events = await listEvents(suite.handle.db, {
      campaign: "the-ashen-crown",
      includeTurns: true,
    });
    expect(events.items.length).toBeGreaterThanOrEqual(2);

    await suite.reset();
    const first = runScript("packages/core/src/seed/demo.ts");
    expect(first.status, first.stderr).toBe(0);
    expect(first.stdout).toContain("seeded demo campaign: the-ashen-crown");
    const second = runScript("packages/core/src/seed/demo.ts");
    expect(second.status, second.stderr).toBe(0);
    expect(second.stdout).toContain("demo seed skipped");
  });

  it("exits non-zero with actionable failures and no credentials on invalid configuration", () => {
    const migrateFailure = runScript("packages/core/src/db/migrate.ts", {
      ROLEPLAY_MIGRATIONS_DIR: join(mediaDir, "missing-migrations"),
    });
    expect(migrateFailure.status).toBe(1);
    const migrateOutput = `${migrateFailure.stdout}${migrateFailure.stderr}`;
    expect(migrateOutput).toContain("database migration failed");
    expect(migrateOutput).not.toContain("postgresql://");
    expect(migrateOutput).not.toContain("roleplay:roleplay");

    const pruneFailure = runScript("packages/core/src/media/prune.ts", {
      DATABASE_URL: "postgresql://roleplay:super-secret-password@127.0.0.1:1/unreachable",
    });
    expect(pruneFailure.status).toBe(1);
    const pruneOutput = `${pruneFailure.stdout}${pruneFailure.stderr}`;
    expect(pruneOutput).toContain("media prune failed");
    expect(pruneOutput).not.toContain("super-secret-password");
  });

  it("prunes old orphan media in-process and through the CLI", async () => {
    const logger = createLogger("silent", 1);
    const recentId = await insertOldOrphan(suite.handle.db, "c", 0);
    const withinDefaultGrace = await runMediaPrune({
      databaseUrl: suite.connectionString,
      mediaDir: join(mediaDir, "media"),
      logger,
    });
    expect(withinDefaultGrace).toBe(0);
    const recentRows = await suite.handle.db.select().from(media).where(eq(media.id, recentId));
    expect(recentRows).toHaveLength(1);
    const firstId = await insertOldOrphan(suite.handle.db, "a");
    const removed = await runMediaPrune({
      databaseUrl: suite.connectionString,
      mediaDir: join(mediaDir, "media"),
      logger,
      graceMs: 0,
    });
    expect(removed).toBeGreaterThanOrEqual(1);
    const firstRows = await suite.handle.db.select().from(media).where(eq(media.id, firstId));
    expect(firstRows).toHaveLength(0);

    const secondId = await insertOldOrphan(suite.handle.db, "b");
    const cli = runScript("packages/core/src/media/prune.ts");
    expect(cli.status, cli.stderr).toBe(0);
    expect(cli.stdout + cli.stderr).toContain("orphaned media pruned");
    const secondRows = await suite.handle.db.select().from(media).where(eq(media.id, secondId));
    expect(secondRows).toHaveLength(0);
  });
});
