import { randomUUID } from "node:crypto";
import { mkdtemp, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const downloadMocks = vi.hoisted(() => ({
  downloadImage: vi.fn(),
  extractImageFromPage: vi.fn(),
}));

vi.mock("../src/media/download.js", () => ({
  downloadImage: downloadMocks.downloadImage,
  extractImageFromPage: downloadMocks.extractImageFromPage,
}));

import {
  LocalMediaStore,
  attachImage,
  createCampaign,
  createCharacter,
  createFaction,
  createItem,
  createSkill,
  getMediaFile,
  media,
  processImage,
  pruneOrphanedMedia,
  removeEntityImage,
  updateCampaignSettings,
  uploadEntityImage,
  type Database,
  type MediaStore,
} from "../src/index.js";
import { startTestDatabase, type TestDatabase } from "./test-db.js";

let testDb: TestDatabase;
let mediaDir: string;
let store: LocalMediaStore;
let imageA: Buffer;
let imageB: Buffer;
let imageC: Buffer;

async function png(red: number, green: number, blue: number): Promise<Buffer> {
  return sharp({
    create: {
      width: 80,
      height: 100,
      channels: 4,
      background: { r: red, g: green, b: blue, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
}

async function fixture() {
  const db = testDb.handle.db;
  const campaign = await createCampaign(db, { name: `Media Edge ${randomUUID().slice(0, 8)}` });
  const npc = await createCharacter(db, { campaign: campaign.id, name: "Mira", role: "npc" });
  return { db, campaign, npc };
}

beforeAll(async () => {
  testDb = await startTestDatabase();
  imageA = await png(10, 20, 30);
  imageB = await png(40, 50, 60);
  imageC = await png(70, 80, 90);
}, 120_000);

afterAll(async () => {
  await testDb.stop();
}, 60_000);

beforeEach(async () => {
  await testDb.reset();
  mediaDir = await mkdtemp(join(tmpdir(), "roleplay-media-service-edges-"));
  store = new LocalMediaStore(mediaDir);
  downloadMocks.downloadImage.mockReset();
  downloadMocks.extractImageFromPage.mockReset();
  downloadMocks.downloadImage.mockResolvedValue(imageA);
  downloadMocks.extractImageFromPage.mockResolvedValue("https://art.wild.example/photo.png");
});

afterEach(async () => {
  await rm(mediaDir, { recursive: true, force: true });
});

describe("media service entity and policy edges", () => {
  it("uploads images for character, faction, item and skill entities", async () => {
    const { db, campaign, npc } = await fixture();
    const faction = await createFaction(db, { campaign: campaign.id, name: "Guild" });
    const item = await createItem(db, { campaign: campaign.id, name: "Token" });
    const skill = await createSkill(db, { campaign: campaign.id, name: "Step" });
    const cases = [
      ["character", npc.id, "portrait"],
      ["faction", faction.id, "emblem"],
      ["item", item.id, "icon"],
      ["skill", skill.id, "icon"],
    ] as const;
    for (const [entityType, entity, kind] of cases) {
      const uploaded = await uploadEntityImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        { campaign: campaign.id, entityType, entity, buffer: imageA, credit: "Artist" },
      );
      expect(uploaded.kind).toBe(kind);
    }
  });

  it("allows exact and wildcard hosts, page extraction and rejects bad hosts", async () => {
    const { db, campaign, npc } = await fixture();
    const options = { mediaStore: store, importDir: mediaDir };
    downloadMocks.downloadImage.mockResolvedValue(imageA);
    const exact = await attachImage(
      db,
      { ...options, imageAllowedHosts: ["cdn.example.com", "*.wild.example"] },
      {
        campaign: campaign.id,
        entityType: "character",
        entity: npc.id,
        imageUrl: "https://cdn.example.com/a.png",
        credit: "Credit",
      },
    );
    expect(downloadMocks.downloadImage).toHaveBeenCalledWith("https://cdn.example.com/a.png", {
      allowedHosts: ["cdn.example.com", "*.wild.example"],
    });
    const [row] = await db.select().from(media).where(eq(media.id, exact.id));
    expect(row?.origin).toBe("agent_search");
    expect(row?.fetchedAt).not.toBeNull();

    downloadMocks.downloadImage.mockResolvedValue(imageB);
    const rootWildcard = await attachImage(
      db,
      { ...options, imageAllowedHosts: ["*.wild.example"] },
      {
        campaign: campaign.id,
        entityType: "character",
        entity: npc.id,
        imageUrl: "https://wild.example/root.png",
      },
    );
    expect(rootWildcard.id).toBeTruthy();

    downloadMocks.downloadImage.mockResolvedValue(imageC);
    const page = await attachImage(
      db,
      { ...options, imageAllowedHosts: ["portal.example", "*.wild.example"] },
      {
        campaign: campaign.id,
        entityType: "character",
        entity: npc.id,
        pageUrl: "https://portal.example/article",
      },
    );
    expect(downloadMocks.extractImageFromPage).toHaveBeenCalledWith(
      "https://portal.example/article",
      { allowedHosts: ["portal.example", "*.wild.example"] },
    );
    const [pageRow] = await db.select().from(media).where(eq(media.id, page.id));
    expect(pageRow?.sourcePage).toBe("https://portal.example/article");
    expect(pageRow?.sourceUrl).toBe("https://art.wild.example/photo.png");

    downloadMocks.downloadImage.mockClear();
    await expect(
      attachImage(
        db,
        { ...options, imageAllowedHosts: ["cdn.example.com", "*.wild.example"] },
        {
          campaign: campaign.id,
          entityType: "character",
          entity: npc.id,
          imageUrl: "https://other.example/x.png",
        },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(downloadMocks.downloadImage).not.toHaveBeenCalled();

    await expect(
      attachImage(
        db,
        { ...options, imageAllowedHosts: [] },
        {
          campaign: campaign.id,
          entityType: "character",
          entity: npc.id,
          imageUrl: "not a url",
        },
      ),
    ).rejects.toThrow();
    await expect(
      attachImage(db, options, {
        campaign: campaign.id,
        entityType: "character",
        entity: npc.id,
      }),
    ).rejects.toThrow();
  });

  it("combines campaign and global image host allowlists and honors the campaign bypass", async () => {
    const { db, campaign, npc } = await fixture();
    const options = { mediaStore: store, importDir: mediaDir };
    const updated = await updateCampaignSettings(db, {
      campaign: campaign.id,
      imageAllowedHosts: ["Campaign.Example", "*.Wild.Example", "campaign.example"],
    });
    expect(updated.imageAllowedHosts).toEqual(["campaign.example", "*.wild.example"]);

    downloadMocks.downloadImage.mockResolvedValue(imageA);
    const image = await attachImage(
      db,
      { ...options, imageAllowedHosts: ["global.example"] },
      {
        campaign: campaign.id,
        entityType: "character",
        entity: npc.id,
        imageUrl: "https://art.wild.example/a.png",
      },
    );
    expect(image.id).toBeTruthy();
    expect(downloadMocks.downloadImage).toHaveBeenCalledWith("https://art.wild.example/a.png", {
      allowedHosts: ["global.example", "campaign.example", "*.wild.example"],
    });

    downloadMocks.downloadImage.mockClear();
    await expect(
      attachImage(
        db,
        { ...options, imageAllowedHosts: ["global.example"] },
        {
          campaign: campaign.id,
          entityType: "character",
          entity: npc.id,
          imageUrl: "https://other.example/x.png",
        },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(downloadMocks.downloadImage).not.toHaveBeenCalled();

    await updateCampaignSettings(db, { campaign: campaign.id, allowAnyImageHost: true });
    downloadMocks.downloadImage.mockResolvedValue(imageB);
    const bypassed = await attachImage(
      db,
      { ...options, imageAllowedHosts: ["global.example"] },
      {
        campaign: campaign.id,
        entityType: "character",
        entity: npc.id,
        imageUrl: "https://any.example/x.png",
      },
    );
    expect(bypassed.id).toBeTruthy();
    expect(downloadMocks.downloadImage).toHaveBeenCalledWith("https://any.example/x.png", {
      allowedHosts: undefined,
    });
  });

  it("rejects import paths outside the import directory and oversized files", async () => {
    const { db, campaign, npc } = await fixture();
    const outside = await mkdtemp(join(tmpdir(), "roleplay-outside-"));
    try {
      const outsideFile = join(outside, "outside.png");
      await writeFile(outsideFile, imageA);
      await expect(
        attachImage(
          db,
          { mediaStore: store, importDir: mediaDir },
          {
            campaign: campaign.id,
            entityType: "character",
            entity: npc.id,
            imagePath: outsideFile,
          },
        ),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    } finally {
      await rm(outside, { recursive: true, force: true });
    }

    const oversized = join(mediaDir, "oversized.png");
    await writeFile(oversized, "");
    await truncate(oversized, 20 * 1024 * 1024 + 1);
    await expect(
      attachImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        {
          campaign: campaign.id,
          entityType: "character",
          entity: npc.id,
          imagePath: oversized,
        },
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    const invalid = join(mediaDir, "invalid.svg");
    await writeFile(invalid, "<svg xmlns='http://www.w3.org/2000/svg'></svg>");
    await expect(
      attachImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        {
          campaign: campaign.id,
          entityType: "character",
          entity: npc.id,
          imagePath: invalid,
        },
      ),
    ).rejects.toThrow(/Image could not be processed/);

    await expect(
      uploadEntityImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        {
          campaign: campaign.id,
          entityType: "character",
          entity: npc.id,
          buffer: Buffer.alloc(20 * 1024 * 1024 + 1),
        },
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("handles no-op removal, shared references, replacement and directory collisions", async () => {
    const { db, campaign, npc } = await fixture();
    const options = { mediaStore: store, importDir: mediaDir };
    await removeEntityImage(db, options, {
      campaign: campaign.id,
      entityType: "character",
      entity: npc.id,
    });

    const second = await createCharacter(db, {
      campaign: campaign.id,
      name: "Bram",
      role: "npc",
    });
    const firstUpload = await uploadEntityImage(db, options, {
      campaign: campaign.id,
      entityType: "character",
      entity: npc.id,
      buffer: imageA,
    });
    const shared = await uploadEntityImage(db, options, {
      campaign: campaign.id,
      entityType: "character",
      entity: second.id,
      buffer: imageA,
    });
    expect(shared.id).toBe(firstUpload.id);
    await removeEntityImage(db, options, {
      campaign: campaign.id,
      entityType: "character",
      entity: npc.id,
    });
    expect(await getMediaFile(db, store, firstUpload.id, "card")).not.toBeNull();

    const replacement = await uploadEntityImage(db, options, {
      campaign: campaign.id,
      entityType: "character",
      entity: second.id,
      buffer: imageB,
    });
    expect(replacement.id).not.toBe(firstUpload.id);
    expect(await getMediaFile(db, store, firstUpload.id, "card")).toBeNull();
    const sameAgain = await uploadEntityImage(db, options, {
      campaign: campaign.id,
      entityType: "character",
      entity: second.id,
      buffer: imageB,
    });
    expect(sameAgain.id).toBe(replacement.id);

    const third = await createCharacter(db, { campaign: campaign.id, name: "Nora", role: "npc" });
    const uploaded = await uploadEntityImage(db, options, {
      campaign: campaign.id,
      entityType: "character",
      entity: third.id,
      buffer: imageC,
    });
    const [row] = await db.select().from(media).where(eq(media.id, uploaded.id));
    await db.insert(media).values({
      sha256: "f".repeat(64),
      storageKey: row!.storageKey,
      kind: row!.kind,
      origin: "system",
      mimeType: row!.mimeType,
      width: row!.width,
      height: row!.height,
      byteSize: row!.byteSize,
      variants: {},
    });
    await removeEntityImage(db, options, {
      campaign: campaign.id,
      entityType: "character",
      entity: third.id,
    });
    expect(await getMediaFile(db, store, uploaded.id, "card")).toBeNull();
    expect(await store.exists(row!.variants.card!)).toBe(true);
  });

  it("repairs empty and missing variants and detects prune/attach races", async () => {
    const { db, campaign, npc } = await fixture();
    const options = { mediaStore: store, importDir: mediaDir };
    const processed = await processImage(imageA, "portrait");
    const preexistingId = randomUUID();
    const storageKey = `portrait/${processed.sha256.slice(0, 2)}/${processed.sha256}`;
    await db.insert(media).values({
      id: preexistingId,
      sha256: processed.sha256,
      storageKey,
      kind: "portrait",
      origin: "generated",
      mimeType: "image/webp",
      width: processed.width,
      height: processed.height,
      byteSize: processed.byteSize,
      variants: {},
    });
    const repaired = await uploadEntityImage(db, options, {
      campaign: campaign.id,
      entityType: "character",
      entity: npc.id,
      buffer: imageA,
    });
    expect(repaired.id).toBe(preexistingId);
    const [repairedRow] = await db.select().from(media).where(eq(media.id, preexistingId));
    expect(Object.keys(repairedRow!.variants)).toHaveLength(3);

    const other = await createCharacter(db, { campaign: campaign.id, name: "Other", role: "npc" });
    const uploaded = await uploadEntityImage(db, options, {
      campaign: campaign.id,
      entityType: "character",
      entity: other.id,
      buffer: imageB,
    });
    const [uploadedRow] = await db.select().from(media).where(eq(media.id, uploaded.id));
    await store.remove(uploadedRow!.variants.card!);
    let firstTransaction = true;
    const repairRaceDb = new Proxy(db, {
      get(target, property, receiver) {
        if (property === "transaction") {
          return async (callback: Parameters<typeof target.transaction>[0]) => {
            if (firstTransaction) {
              firstTransaction = false;
              await db.delete(media).where(eq(media.id, uploaded.id));
            }
            return target.transaction(callback);
          };
        }
        return Reflect.get(target, property, receiver) as unknown;
      },
    }) as Database;
    await expect(
      uploadEntityImage(repairRaceDb, options, {
        campaign: campaign.id,
        entityType: "character",
        entity: other.id,
        buffer: imageB,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    firstTransaction = true;
    const insertRaceDb = new Proxy(db, {
      get(target, property, receiver) {
        if (property === "transaction") {
          return async (callback: Parameters<typeof target.transaction>[0]) => {
            if (firstTransaction) {
              firstTransaction = false;
              const processedB = await processImage(imageC, "portrait");
              await db.insert(media).values({
                sha256: processedB.sha256,
                storageKey: `portrait/${processedB.sha256.slice(0, 2)}/${processedB.sha256}`,
                kind: "portrait",
                origin: "generated",
                mimeType: "image/webp",
                width: processedB.width,
                height: processedB.height,
                byteSize: processedB.byteSize,
                variants: {},
              });
            }
            return target.transaction(callback);
          };
        }
        return Reflect.get(target, property, receiver) as unknown;
      },
    }) as Database;
    const raced = await uploadEntityImage(insertRaceDb, options, {
      campaign: campaign.id,
      entityType: "character",
      entity: npc.id,
      buffer: imageC,
    });
    expect(raced.id).toBeTruthy();

    firstTransaction = true;
    const attachRaceDb = new Proxy(db, {
      get(target, property, receiver) {
        if (property === "transaction") {
          return async (callback: Parameters<typeof target.transaction>[0]) => {
            if (firstTransaction) {
              firstTransaction = false;
            } else {
              await db.delete(media);
            }
            return target.transaction(callback);
          };
        }
        return Reflect.get(target, property, receiver) as unknown;
      },
    }) as Database;
    await expect(
      uploadEntityImage(attachRaceDb, options, {
        campaign: campaign.id,
        entityType: "character",
        entity: other.id,
        buffer: imageC,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("keeps original errors when cleanup rejects and handles pruning adapters", async () => {
    const { db, campaign, npc } = await fixture();
    let puts = 0;
    const failingStore: MediaStore = {
      put: async () => {
        puts += 1;
        if (puts === 1) throw new Error("disk full");
      },
      get: async () => Buffer.alloc(0),
      exists: async () => false,
      remove: async () => undefined,
      removeDirectory: async () => {
        throw new Error("cleanup failed");
      },
      resolvePath: (relative) => join(mediaDir, relative),
    };
    await expect(
      uploadEntityImage(
        db,
        { mediaStore: failingStore, importDir: mediaDir },
        { campaign: campaign.id, entityType: "character", entity: npc.id, buffer: imageA },
      ),
    ).rejects.toThrow(/disk full/);

    const noListStore: MediaStore = {
      put: async () => undefined,
      get: async () => Buffer.alloc(0),
      exists: async () => false,
      remove: async () => undefined,
      removeDirectory: async () => undefined,
      resolvePath: (relative) => join(mediaDir, relative),
    };
    expect(await pruneOrphanedMedia(db, noListStore, { graceMs: 0 })).toBe(0);

    const uploaded = await uploadEntityImage(
      db,
      { mediaStore: store, importDir: mediaDir },
      { campaign: campaign.id, entityType: "character", entity: npc.id, buffer: imageA },
    );
    const [row] = await db.select().from(media).where(eq(media.id, uploaded.id));
    const old = new Date(0);
    const adapter: MediaStore & {
      listDirectories: () => Promise<Array<{ path: string; modifiedAt: Date }>>;
    } = {
      put: store.put.bind(store),
      get: store.get.bind(store),
      exists: store.exists.bind(store),
      remove: store.remove.bind(store),
      removeDirectory: store.removeDirectory.bind(store),
      resolvePath: store.resolvePath.bind(store),
      listDirectories: async () => {
        await db.insert(media).values({
          sha256: "e".repeat(64),
          storageKey: "portrait/ee/race",
          kind: "portrait",
          origin: "system",
          mimeType: "image/webp",
          width: 10,
          height: 10,
          byteSize: 100,
          variants: {},
        });
        return [
          { path: row!.storageKey, modifiedAt: old },
          { path: "portrait/ee/race", modifiedAt: old },
        ];
      },
    };
    expect(await pruneOrphanedMedia(db, adapter, { graceMs: 0 })).toBe(0);
    expect(await db.select().from(media)).toHaveLength(2);
  });

  it("returns null for missing media/variants and rethrows unexpected storage errors", async () => {
    const { db, campaign, npc } = await fixture();
    expect(await getMediaFile(db, store, randomUUID(), "card")).toBeNull();
    const uploaded = await uploadEntityImage(
      db,
      { mediaStore: store, importDir: mediaDir },
      { campaign: campaign.id, entityType: "character", entity: npc.id, buffer: imageA },
    );
    expect(await getMediaFile(db, store, uploaded.id, "missing")).toBeNull();
    const denied: MediaStore = {
      put: async () => undefined,
      get: async () => {
        throw Object.assign(new Error("denied"), { code: "EACCES" });
      },
      exists: async () => true,
      remove: async () => undefined,
      removeDirectory: async () => undefined,
      resolvePath: (relative) => join(mediaDir, relative),
    };
    await expect(getMediaFile(db, denied, uploaded.id, "card")).rejects.toMatchObject({
      code: "EACCES",
    });
  });
});
