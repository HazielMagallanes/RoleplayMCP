import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  LocalMediaStore,
  createCampaign,
  createCharacter,
  createLogger,
  type AppConfig,
} from "@roleplay/core";
import { createWebApp } from "@roleplay/web/app";
import { afterAll, beforeAll, beforeEach } from "vitest";
import { openSuiteDatabase, type SuiteDatabase } from "../../support/database.js";

export let suite: SuiteDatabase;
export let mediaDir: string;
export let app: Awaited<ReturnType<typeof createWebApp>>["app"];

beforeAll(async () => {
  suite = await openSuiteDatabase();
  mediaDir = await mkdtemp(join(tmpdir(), "roleplay-web-test-"));
  const created = createWebApp({
    db: suite.handle.db,
    config: testConfig(),
    mediaStore: new LocalMediaStore(mediaDir),
    logger: createLogger("silent", 1),
  });
  app = created.app;
});

afterAll(async () => {
  await suite.close();
  await rm(mediaDir, { recursive: true, force: true });
}, 60_000);

beforeEach(async () => {
  await suite.reset();
}, 30_000);

export async function fixture() {
  const campaign = await createCampaign(suite.handle.db, {
    name: "Web Crown",
    genre: "Dark fantasy",
    premise: "A web test.",
    worldDateLabel: "Long Night",
  });
  const pc = await createCharacter(suite.handle.db, {
    campaign: campaign.id,
    name: "Kael",
    role: "pc",
    summary: "A test PC",
  });
  return { campaign, pc };
}

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    databaseUrl: suite.connectionString,
    mediaDir,
    importDir: mediaDir,
    webHost: "127.0.0.1",
    webPort: 4317,
    logLevel: "silent",
    ...overrides,
  };
}
