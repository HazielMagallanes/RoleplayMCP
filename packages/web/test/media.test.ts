import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomFillSync } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import {
  LocalMediaStore,
  createCampaign,
  createCharacter,
  createLogger,
  type AppConfig,
} from "@roleplay/core";
import { createWebApp } from "../src/app.js";
import { startTestDatabase, type TestDatabase } from "../../core/test/test-db.js";

let testDb: TestDatabase;
let mediaDir: string;
let mediaStore: LocalMediaStore;
let app: ReturnType<typeof createWebApp>["app"];

beforeAll(async () => {
  testDb = await startTestDatabase();
  mediaDir = await mkdtemp(join(tmpdir(), "roleplay-web-test-"));
  mediaStore = new LocalMediaStore(mediaDir);
  const created = createWebApp({
    db: testDb.handle.db,
    config: testConfig(),
    mediaStore,
    logger: createLogger("silent", 1),
  });
  app = created.app;
});

function makeApp(desktop = false): ReturnType<typeof createWebApp>["app"] {
  return createWebApp({
    db: testDb.handle.db,
    config: testConfig(),
    mediaStore,
    logger: createLogger("silent", 1),
    desktop,
    serveUi: !desktop,
  }).app;
}

afterAll(async () => {
  await testDb.stop();
  await rm(mediaDir, { recursive: true, force: true });
}, 60_000);

beforeEach(async () => {
  await testDb.reset();
}, 30_000);

function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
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

async function fixture() {
  const campaign = await createCampaign(testDb.handle.db, {
    name: "Web Crown",
    genre: "Dark fantasy",
    premise: "A web test.",
    worldDateLabel: "Long Night",
  });
  const pc = await createCharacter(testDb.handle.db, {
    campaign: campaign.id,
    name: "Kael",
    role: "pc",
    summary: "A test PC",
  });
  return { campaign, pc };
}

describe("web media", () => {
  it("returns 404 for malformed media ids", async () => {
    const response = await app.request("/media/not-a-uuid/card");
    expect(response.status).toBe(404);
  });

  it("accepts a valid image larger than the JSON body limit", async () => {
    const { campaign, pc } = await fixture();
    const width = 1400;
    const raw = Buffer.alloc(width * width * 4);
    randomFillSync(raw);
    const image = await sharp(raw, {
      raw: { width, height: width, channels: 4 },
    })
      .png()
      .toBuffer();
    expect(image.byteLength).toBeGreaterThan(2 * 1024 * 1024);

    const form = new FormData();
    form.set("campaign", campaign.slug);
    form.set("entityType", "character");
    form.set("entity", pc.name);
    form.set("file", new File([new Uint8Array(image)], "large.png", { type: "image/png" }));

    const upload = await app.request("/api/images", { method: "POST", body: form });
    expect(upload.status).toBe(201);
  }, 60_000);

  it("allows the Tauri desktop origin to embed media while keeping web mode same-origin", async () => {
    const { campaign, pc } = await fixture();
    const image = await sharp({
      create: {
        width: 32,
        height: 32,
        channels: 4,
        background: { r: 20, g: 40, b: 60, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    const form = new FormData();
    form.set("campaign", campaign.slug);
    form.set("entityType", "character");
    form.set("entity", pc.name);
    form.set("file", new File([new Uint8Array(image)], "portrait.png", { type: "image/png" }));
    const upload = await app.request("/api/images", { method: "POST", body: form });
    expect(upload.status).toBe(201);
    const cardUrl = ((await upload.json()) as { image: { variants: Record<string, string> } }).image
      .variants.card!;

    const webMedia = await app.request(cardUrl);
    expect(webMedia.status).toBe(200);
    expect(webMedia.headers.get("cross-origin-resource-policy")).toBe("same-origin");

    const desktopApp = makeApp(true);
    const desktopMedia = await desktopApp.request(cardUrl, {
      headers: { origin: "tauri://localhost" },
    });
    expect(desktopMedia.status).toBe(200);
    expect(desktopMedia.headers.get("content-type")).toBe("image/webp");
    expect(desktopMedia.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
    expect(desktopMedia.headers.get("access-control-allow-origin")).toBe("tauri://localhost");

    const session = await desktopApp.request("/api/session", {
      headers: { origin: "tauri://localhost" },
    });
    expect(session.status).toBe(200);
    expect(session.headers.get("cross-origin-resource-policy")).toBe("same-origin");
  });

  it("uploads and removes a player character portrait through the UI endpoint", async () => {
    const { campaign, pc } = await fixture();
    const image = await sharp({
      create: {
        width: 500,
        height: 700,
        channels: 4,
        background: { r: 120, g: 90, b: 60, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const form = new FormData();
    form.set("campaign", campaign.slug);
    form.set("entityType", "character");
    form.set("entity", pc.name);
    form.set("file", new File([new Uint8Array(image)], "portrait.png", { type: "image/png" }));

    const upload = await app.request("/api/images", { method: "POST", body: form });
    expect(upload.status).toBe(201);
    const uploaded = (await upload.json()) as { image: { variants: Record<string, string> } };
    const cardUrl = uploaded.image.variants.card;
    expect(cardUrl).toContain("/media/");

    const mediaResponse = await app.request(cardUrl!);
    expect(mediaResponse.status).toBe(200);
    expect(mediaResponse.headers.get("content-type")).toBe("image/webp");
    expect(mediaResponse.headers.get("cache-control")).toContain("public");
    expect(mediaResponse.headers.get("vary")).toContain("cookie");
    const etag = mediaResponse.headers.get("etag");
    expect(etag).toBeTruthy();
    const notModified = await app.request(cardUrl!, {
      headers: { "if-none-match": etag! },
    });
    expect(notModified.status).toBe(304);
    expect(notModified.headers.get("cache-control")).toContain("public");
    expect(notModified.headers.get("etag")).toBe(etag);

    const weakNotModified = await app.request(cardUrl!, {
      headers: { "if-none-match": `W/${etag}` },
    });
    expect(weakNotModified.status).toBe(304);

    const listNotModified = await app.request(cardUrl!, {
      headers: { "if-none-match": `"other", ${etag}` },
    });
    expect(listNotModified.status).toBe(304);

    const detailResponse = await app.request(
      `/api/campaigns/${campaign.slug}/characters/${encodeURIComponent(pc.name)}`,
    );
    const detail = (await detailResponse.json()) as {
      character: { imageUrl: string | null };
    };
    expect(detail.character.imageUrl).toBe(cardUrl);

    const remove = await app.request(
      `/api/campaigns/${campaign.slug}/images/character/${encodeURIComponent(pc.name)}`,
      { method: "DELETE" },
    );
    expect(remove.status).toBe(200);
    const clearedResponse = await app.request(
      `/api/campaigns/${campaign.slug}/characters/${encodeURIComponent(pc.name)}`,
    );
    const cleared = (await clearedResponse.json()) as {
      character: { imageUrl: string | null };
    };
    expect(cleared.character.imageUrl).toBeNull();
  });
});
