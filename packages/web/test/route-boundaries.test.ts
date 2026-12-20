import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  LocalMediaStore,
  createCampaign,
  createCharacter,
  createFaction,
  createItem,
  createLogger,
  createSkill,
  recordEvent,
  setWorldSection,
  type AppConfig,
} from "@roleplay/core";
import { createWebApp } from "../src/app.js";
import { startTestDatabase, type TestDatabase } from "../../core/test/test-db.js";

let testDb: TestDatabase;
let mediaDir: string;

beforeAll(async () => {
  testDb = await startTestDatabase();
  mediaDir = await mkdtemp(join(tmpdir(), "roleplay-web-boundaries-"));
}, 120_000);

afterAll(async () => {
  await testDb.stop();
  await rm(mediaDir, { recursive: true, force: true });
}, 60_000);

beforeEach(async () => {
  await testDb.reset();
}, 30_000);

function config(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    databaseUrl: testDb.connectionString,
    mediaDir,
    importDir: mediaDir,
    webHost: "127.0.0.1",
    webPort: 4317,
    logLevel: "silent",
    ...overrides,
  };
}

function makeApp(overrides: Partial<AppConfig> = {}) {
  return createWebApp({
    db: testDb.handle.db,
    config: config(overrides),
    mediaStore: new LocalMediaStore(mediaDir),
    logger: createLogger("silent", 1),
  }).app;
}

async function seedCampaign() {
  const db = testDb.handle.db;
  const campaign = await createCampaign(db, { name: "Boundary Crown" });
  const kael = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
  const faction = await createFaction(db, { campaign: campaign.id, name: "Harbor Guild" });
  await createItem(db, {
    campaign: campaign.id,
    name: "Guild token",
    type: "trinket",
    rarity: "rare",
  });
  await createSkill(db, { campaign: campaign.id, name: "Shadowstep" });
  await recordEvent(db, {
    campaign: campaign.id,
    title: "Dock favor",
    summary: "Kael helps the Harbor Guild.",
    participants: ["Kael"],
    factions: ["Harbor Guild"],
    kind: "scene",
  });
  await setWorldSection(db, {
    campaign: campaign.id,
    title: "Current situation",
    content: "The docks are flooded.",
  });
  return { campaign, kael, faction };
}

describe("read route query combinations", () => {
  it("serves filtered items, skills, factions, events and world sections", async () => {
    const app = makeApp();
    const { campaign, kael, faction } = await seedCampaign();
    const slug = campaign.slug;

    const items = await app.request(
      `/api/campaigns/${slug}/items?q=token&type=trinket&rarity=rare&limit=10`,
    );
    expect(items.status).toBe(200);
    expect(((await items.json()) as { items: unknown[] }).items).toHaveLength(1);

    const skills = await app.request(`/api/campaigns/${slug}/skills?limit=10`);
    expect(skills.status).toBe(200);
    expect(((await skills.json()) as { items: { name: string }[] }).items[0]?.name).toBe(
      "Shadowstep",
    );

    const factionDetail = await app.request(
      `/api/campaigns/${slug}/factions/${encodeURIComponent(faction.name)}`,
    );
    expect(factionDetail.status).toBe(200);
    const factionBody = (await factionDetail.json()) as {
      faction: { name: string };
      events: { title: string }[];
    };
    expect(factionBody.faction.name).toBe("Harbor Guild");
    expect(factionBody.events.map((event) => event.title)).toEqual(["Dock favor"]);

    const events = await app.request(
      `/api/campaigns/${slug}/events?character=Kael&faction=Harbor%20Guild&kind=scene&q=favor&includeTurns=false&limit=5`,
    );
    expect(events.status).toBe(200);
    expect(((await events.json()) as { items: unknown[] }).items).toHaveLength(1);

    const turns = await app.request(`/api/campaigns/${slug}/events?includeTurns=true&limit=5`);
    expect(turns.status).toBe(200);
    const turnsBody = (await turns.json()) as { items: unknown[] };
    expect(Array.isArray(turnsBody.items)).toBe(true);

    const memberEvents = await app.request(
      `/api/campaigns/${slug}/events?character=${kael.id}&faction=${faction.id}`,
    );
    expect(memberEvents.status).toBe(200);
    expect(((await memberEvents.json()) as { items: unknown[] }).items).toHaveLength(1);

    const world = await app.request(`/api/campaigns/${slug}/world`);
    expect(world.status).toBe(200);
    const worldBody = (await world.json()) as {
      sections: { title: string }[];
      truncated?: string[];
    };
    expect(worldBody.sections.map((section) => section.title)).toEqual(["Current situation"]);
    expect(worldBody.truncated).toBeUndefined();
  });
});

describe("session endpoint boundaries", () => {
  const token = "web-boundaries-token-0123456789abcdef";

  it("rejects malformed or tokenless session bodies and clears sessions safely", async () => {
    const app = makeApp({ apiToken: token });
    const malformed = await app.request("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    });
    expect(malformed.status).toBe(400);
    expect(((await malformed.json()) as { error: { message: string } }).error.message).toBe(
      "A JSON body is required.",
    );

    const tokenless = await app.request("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(tokenless.status).toBe(400);
    expect(((await tokenless.json()) as { error: { message: string } }).error.message).toBe(
      "A JSON body with a token is required.",
    );

    const cleared = await app.request("/api/session", { method: "DELETE" });
    expect(cleared.status).toBe(200);
    expect(cleared.headers.get("set-cookie")).toContain("roleplay_session=");
  });

  it("reports rate limiting on session reads and writes once the shared token budget is exhausted", async () => {
    const app = makeApp({ apiToken: token });
    for (let index = 0; index < 10; index += 1) {
      const failure = await app.request("/api/campaigns", {
        headers: { authorization: "Bearer wrong-token" },
      });
      expect(failure.status).toBe(401);
    }
    const sessionRead = await app.request("/api/session", {
      headers: { authorization: "Bearer wrong-token" },
    });
    expect(sessionRead.status).toBe(429);
    expect(sessionRead.headers.get("retry-after")).toBeTruthy();

    const sessionWrite = await app.request("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: "wrong-token" }),
    });
    expect(sessionWrite.status).toBe(429);
    expect(sessionWrite.headers.get("retry-after")).toBeTruthy();
  });
});

describe("multipart and deletion validation", () => {
  it("returns actionable 400s for missing files, entity fields, campaigns and invalid entity types", async () => {
    const app = makeApp();
    const { campaign } = await seedCampaign();
    const slug = campaign.slug;

    const missingFile = new FormData();
    missingFile.set("campaign", slug);
    missingFile.set("entityType", "character");
    missingFile.set("entity", "Kael");
    const noFile = await app.request("/api/images", { method: "POST", body: missingFile });
    expect(noFile.status).toBe(400);
    expect(((await noFile.json()) as { error: { message: string } }).error.message).toContain(
      "file",
    );

    const file = new File([new Uint8Array([1, 2, 3])], "portrait.png", { type: "image/png" });

    const badType = new FormData();
    badType.set("campaign", slug);
    badType.set("entityType", "spaceship");
    badType.set("entity", "Kael");
    badType.set("file", file);
    const invalidType = await app.request("/api/images", { method: "POST", body: badType });
    expect(invalidType.status).toBe(400);
    expect(((await invalidType.json()) as { error: { message: string } }).error.message).toBe(
      "Unknown image entity type.",
    );

    const noEntity = new FormData();
    noEntity.set("campaign", slug);
    noEntity.set("entityType", "character");
    noEntity.set("file", file);
    const missingEntity = await app.request("/api/images", { method: "POST", body: noEntity });
    expect(missingEntity.status).toBe(400);
    expect(((await missingEntity.json()) as { error: { message: string } }).error.message).toBe(
      "Entity is required.",
    );

    const noCampaign = new FormData();
    noCampaign.set("entityType", "character");
    noCampaign.set("entity", "Kael");
    noCampaign.set("file", new File([new Uint8Array([1])], "portrait.png", { type: "image/png" }));
    const missingCampaign = await app.request("/api/images", {
      method: "POST",
      body: noCampaign,
    });
    expect(missingCampaign.status).toBe(400);
    expect(((await missingCampaign.json()) as { error: { message: string } }).error.message).toBe(
      "Campaign is required.",
    );

    const invalidDelete = await app.request(`/api/campaigns/${slug}/images/spaceship/Kael`, {
      method: "DELETE",
    });
    expect(invalidDelete.status).toBe(400);
    expect(((await invalidDelete.json()) as { error: { message: string } }).error.message).toBe(
      "Unknown image entity type.",
    );
  });

  it("rejects a malformed multipart body before reading fields", async () => {
    const app = makeApp();
    const response = await app.request("/api/images", {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=broken" },
      body: "--not-the-boundary",
    });
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: { message: string } }).error.message).toMatch(
      /multipart|file/i,
    );
  });
});
