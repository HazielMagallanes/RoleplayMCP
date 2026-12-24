import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync } from "node:fs";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { DEFAULT_THEME } from "@roleplay/contracts";
import {
  AppError,
  LocalMediaStore,
  attachImage,
  buildTheme,
  createCampaign,
  createCharacter,
  getCharacterById,
  getMediaFile,
  imageDownloadInternals,
  media,
  processImage,
  pruneOrphanedMedia,
  removeEntityImage,
  updateCampaignSettings,
  updateCharacter,
  uploadEntityImage,
} from "../src/index.js";
import { startTestDatabase, type TestDatabase } from "./test-db.js";

let testDb: TestDatabase;
let mediaDir: string;

beforeAll(async () => {
  testDb = await startTestDatabase();
  mediaDir = await mkdtemp(join(tmpdir(), "roleplay-media-"));
}, 120_000);

afterAll(async () => {
  await testDb.stop();
  await rm(mediaDir, { recursive: true, force: true });
}, 60_000);

beforeEach(async () => {
  await testDb.reset();
}, 30_000);

async function campaignFixture() {
  return createCampaign(testDb.handle.db, {
    name: "Test Crown",
    genre: "Dark fantasy",
    premise: "A test campaign.",
    worldYear: 12,
    worldDateLabel: "First Frost",
  });
}

describe("themes", () => {
  it("merges partial custom palettes with the existing colors", () => {
    const base = { ...DEFAULT_THEME, accent: "#f5c56b" };
    const next = buildTheme({ accent: "#8fa3b8" }, base);
    expect(next.background).toBe(base.background);
    expect(next.surface).toBe(base.surface);
    expect(next.accent).toBe("#8fa3b8");
    expect(next.preset).toBe("custom");
  });
});

describe("image safety", () => {
  it("rejects SVG and accepts supported raster formats", async () => {
    await expect(
      processImage(
        Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="red"/></svg>',
        ),
        "portrait",
      ),
    ).rejects.toThrow(/Unsupported image format/);

    const png = await sharp({
      create: {
        width: 20,
        height: 20,
        channels: 4,
        background: { r: 20, g: 30, b: 40, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    const processed = await processImage(png, "portrait");
    expect(processed.mimeType).toBe("image/webp");
    expect(processed.byteSize).toBe(
      processed.variants.full.length +
        processed.variants.card.length +
        processed.variants.thumb.length,
    );
  });

  it("bounds huge uploads and oversized dimensions", async () => {
    await expect(processImage(Buffer.alloc(20 * 1024 * 1024 + 1), "portrait")).rejects.toThrow(
      /larger than 20 MB/,
    );
    const wide = await sharp({
      create: { width: 10_001, height: 1, channels: 3, background: { r: 1, g: 2, b: 3 } },
    })
      .png()
      .toBuffer();
    await expect(processImage(wide, "portrait")).rejects.toThrow(/10000px/);
  });

  it("processes square emblem and icon images with and without alpha", async () => {
    const alpha = await sharp({
      create: {
        width: 32,
        height: 32,
        channels: 4,
        background: { r: 1, g: 2, b: 3, alpha: 0.5 },
      },
    })
      .png()
      .toBuffer();
    const opaque = await sharp({
      create: { width: 32, height: 32, channels: 3, background: { r: 4, g: 5, b: 6 } },
    })
      .png()
      .toBuffer();
    const emblem = await processImage(alpha, "emblem");
    expect(emblem.variants.full.byteLength).toBeGreaterThan(0);
    const icon = await processImage(opaque, "icon");
    expect(icon.variants.card.byteLength).toBeGreaterThan(0);
  });

  it("classifies private, mapped and public addresses", () => {
    for (const address of [
      "127.0.0.1",
      "10.0.0.1",
      "169.254.169.254",
      "::1",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "fd00::1",
      "fe80::1",
    ]) {
      expect(imageDownloadInternals.isPublicAddress(address)).toBe(false);
    }
    expect(imageDownloadInternals.isPublicAddress("8.8.8.8")).toBe(true);
    expect(imageDownloadInternals.isPublicAddress("2001:4860:4860::8888")).toBe(true);
  });
});

describe("media", () => {
  it("stores variants, rejects agent images for PCs, and allows user uploads", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    const store = new LocalMediaStore(mediaDir);
    const image = await sharp({
      create: {
        width: 600,
        height: 800,
        channels: 4,
        background: { r: 80, g: 60, b: 100, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    await expect(
      attachImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        {
          entityType: "character",
          entity: pc.name,
          imageUrl: "https://example.com/portrait.png",
        },
      ),
    ).rejects.toBeInstanceOf(AppError);

    const noAuto = await createCampaign(db, { name: "No Auto Art", autoImagesEnabled: false });
    await createCharacter(db, { campaign: noAuto.id, name: "Mira", role: "npc" });
    await expect(
      attachImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        {
          campaign: noAuto.id,
          entityType: "character",
          entity: "Mira",
          imageUrl: "https://example.com/portrait.png",
        },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const uploaded = await uploadEntityImage(
      db,
      { mediaStore: store, importDir: mediaDir },
      { campaign: campaign.id, entityType: "character", entity: pc.name, buffer: image },
    );
    expect(uploaded.variants.card).toContain("/media/");
    const sheet = await getCharacterById(db, campaign.id, pc.name);
    expect(sheet.imageUrl).toContain("/media/");

    const file = await getMediaFile(db, store, uploaded.id, "card");
    expect(file?.data.byteLength).toBeGreaterThan(0);
    expect(file?.contentType).toBe("image/webp");

    await removeEntityImage(
      db,
      { mediaStore: store, importDir: mediaDir },
      { campaign: campaign.id, entityType: "character", entity: pc.name },
      campaign.id,
      true,
    );
    const cleared = await getCharacterById(db, campaign.id, pc.name);
    expect(cleared.imageUrl).toBeNull();

    const [firstUpload, secondUpload] = await Promise.all([
      uploadEntityImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        { campaign: campaign.id, entityType: "character", entity: pc.name, buffer: image },
      ),
      uploadEntityImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        { campaign: campaign.id, entityType: "character", entity: pc.name, buffer: image },
      ),
    ]);
    expect(firstUpload.id).toBe(secondUpload.id);
    expect(await getMediaFile(db, store, firstUpload.id, "card")).not.toBeNull();

    const [row] = await db.select().from(media).where(eq(media.id, firstUpload.id)).limit(1);
    expect(row).toBeDefined();
    await store.removeDirectory(row!.storageKey);
    expect(await getMediaFile(db, store, firstUpload.id, "card")).toBeNull();
  });

  it("reconciles stale rows and orphan files", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    const store = new LocalMediaStore(mediaDir);
    const image = await sharp({
      create: {
        width: 300,
        height: 400,
        channels: 4,
        background: { r: 20, g: 40, b: 60, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    const uploaded = await uploadEntityImage(
      db,
      { mediaStore: store, importDir: mediaDir },
      { campaign: campaign.id, entityType: "character", entity: pc.name, buffer: image },
    );
    const [row] = await db.select().from(media).where(eq(media.id, uploaded.id)).limit(1);
    expect(row).toBeDefined();
    await store.removeDirectory(row!.storageKey);

    const removed = await pruneOrphanedMedia(db, store, { graceMs: 0 });
    expect(removed).toBeGreaterThanOrEqual(1);
    expect(await db.select().from(media).where(eq(media.id, uploaded.id))).toHaveLength(0);
    expect(await store.exists("portrait/ff/orphan/full.webp")).toBe(false);

    await store.put("portrait/ff/orphan/full.webp", Buffer.from("orphan"));
    await pruneOrphanedMedia(db, store, { graceMs: 0 });
    expect(await store.exists("portrait/ff/orphan/full.webp")).toBe(false);
  });

  it("counts a pruned media row once, not once per directory", async () => {
    const db = testDb.handle.db;
    const store = new LocalMediaStore(mediaDir);
    const [row] = await db
      .insert(media)
      .values({
        sha256: "d".repeat(64),
        storageKey: "portrait/dd/prune-count",
        kind: "portrait",
        origin: "upload",
        mimeType: "image/webp",
        width: 10,
        height: 10,
        byteSize: 100,
        variants: {},
      })
      .returning({ id: media.id });
    expect(row).toBeDefined();

    const removed = await pruneOrphanedMedia(db, store, { graceMs: 0 });
    expect(removed).toBe(1);
  });

  it("does not treat a future mtime as grace when grace is disabled", async () => {
    const db = testDb.handle.db;
    const store = new LocalMediaStore(mediaDir);
    const relative = "portrait/aa/future/full.webp";
    await store.put(relative, Buffer.from("future"));
    const future = new Date(Date.now() + 5_000);
    await utimes(store.resolvePath("portrait/aa/future"), future, future);

    await pruneOrphanedMedia(db, store, { graceMs: 0 });
    expect(await store.exists(relative)).toBe(false);
  });

  it("drops a media row when any variant is missing", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    const store = new LocalMediaStore(mediaDir);
    const image = await sharp({
      create: {
        width: 300,
        height: 400,
        channels: 4,
        background: { r: 30, g: 50, b: 70, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    const uploaded = await uploadEntityImage(
      db,
      { mediaStore: store, importDir: mediaDir },
      { campaign: campaign.id, entityType: "character", entity: pc.name, buffer: image },
    );
    const [row] = await db.select().from(media).where(eq(media.id, uploaded.id)).limit(1);
    expect(row).toBeDefined();
    await store.remove(row!.variants.full!);

    const removed = await pruneOrphanedMedia(db, store, { graceMs: 0 });
    expect(removed).toBeGreaterThanOrEqual(1);
    expect(await db.select().from(media).where(eq(media.id, uploaded.id))).toHaveLength(0);
  });

  it("rejects uploads when the global media quota is exhausted", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    const store = new LocalMediaStore(mediaDir);
    await db.insert(media).values({
      sha256: "f".repeat(64),
      storageKey: "portrait/ff/quota",
      kind: "portrait",
      origin: "generated",
      mimeType: "image/webp",
      width: 1,
      height: 1,
      byteSize: 512 * 1024 * 1024,
      variants: {},
    });
    const image = await sharp({
      create: {
        width: 200,
        height: 300,
        channels: 4,
        background: { r: 10, g: 20, b: 30, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    await expect(
      uploadEntityImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        { campaign: campaign.id, entityType: "character", entity: pc.name, buffer: image },
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await db.delete(media).where(eq(media.sha256, "f".repeat(64)));
  });
});

describe("media hardening", () => {
  it("does not write variants when the storage quota rejects an upload", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    await createCharacter(db, { campaign: campaign.id, name: "Quota NPC", role: "npc" });
    const store = new LocalMediaStore(mediaDir);

    const control = await sharp({
      create: { width: 2, height: 2, channels: 3, background: { r: 1, g: 2, b: 3 } },
    })
      .png()
      .toBuffer();
    await uploadEntityImage(
      db,
      { mediaStore: store, importDir: mediaDir },
      { campaign: campaign.id, entityType: "character", entity: "Quota NPC", buffer: control },
    );

    await db.insert(media).values({
      sha256: "f".repeat(64),
      storageKey: `portrait/ff/${"f".repeat(64)}`,
      kind: "portrait",
      origin: "system",
      mimeType: "image/webp",
      width: 1,
      height: 1,
      byteSize: 600_000_000,
      variants: {},
    });

    const rejected = await sharp({
      create: { width: 3, height: 3, channels: 3, background: { r: 4, g: 5, b: 6 } },
    })
      .png()
      .toBuffer();
    const processed = await processImage(rejected, "portrait");
    await expect(
      uploadEntityImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        { campaign: campaign.id, entityType: "character", entity: "Quota NPC", buffer: rejected },
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(
      existsSync(join(mediaDir, "portrait", processed.sha256.slice(0, 2), processed.sha256)),
    ).toBe(false);
    expect(await db.select().from(media).where(eq(media.sha256, processed.sha256))).toHaveLength(0);

    const importPath = join(mediaDir, "attach-probe.png");
    await writeFile(importPath, rejected);
    await expect(
      attachImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        {
          campaign: campaign.id,
          entityType: "character",
          entity: "Quota NPC",
          imagePath: importPath,
        },
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(
      existsSync(join(mediaDir, "portrait", processed.sha256.slice(0, 2), processed.sha256)),
    ).toBe(false);
  }, 120_000);

  it("denies agent remote images when no host is allowlisted and keeps local imports working", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    await createCharacter(db, { campaign: campaign.id, name: "Remote NPC", role: "npc" });
    const store = new LocalMediaStore(mediaDir);
    const image = await sharp({
      create: { width: 2, height: 2, channels: 3, background: { r: 7, g: 8, b: 9 } },
    })
      .png()
      .toBuffer();

    await expect(
      attachImage(
        db,
        { mediaStore: store, importDir: mediaDir, imageAllowedHosts: [] },
        {
          campaign: campaign.id,
          entityType: "character",
          entity: "Remote NPC",
          imageUrl: "https://example.com/x.png",
        },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const importPath = join(mediaDir, "local-probe.png");
    await writeFile(importPath, image);
    const attached = await attachImage(
      db,
      { mediaStore: store, importDir: mediaDir, imageAllowedHosts: [] },
      {
        campaign: campaign.id,
        entityType: "character",
        entity: "Remote NPC",
        imagePath: importPath,
      },
    );
    expect(attached.variants.card).toContain("/media/");
  }, 60_000);

  it("allows a per-campaign image host opt-out without weakening the private-address guard", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    await createCharacter(db, { campaign: campaign.id, name: "Allowlist NPC", role: "npc" });
    const store = new LocalMediaStore(mediaDir);
    expect(campaign.allowAnyImageHost).toBe(false);

    await expect(
      attachImage(
        db,
        { mediaStore: store, importDir: mediaDir, imageAllowedHosts: [] },
        {
          campaign: campaign.id,
          entityType: "character",
          entity: "Allowlist NPC",
          imageUrl: "https://example.com/x.png",
        },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const updated = await updateCampaignSettings(db, {
      campaign: campaign.id,
      allowAnyImageHost: true,
    });
    expect(updated.allowAnyImageHost).toBe(true);
    expect(updated.autoImagesEnabled).toBe(true);

    // The hostname allowlist is bypassed, but the download guard still rejects
    // private targets before any DNS or HTTP request.
    const privateAttempt = attachImage(
      db,
      { mediaStore: store, importDir: mediaDir, imageAllowedHosts: [] },
      {
        campaign: campaign.id,
        entityType: "character",
        entity: "Allowlist NPC",
        imageUrl: "https://127.0.0.1/x.png",
      },
    );
    await expect(privateAttempt).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(privateAttempt).rejects.toThrow(/private address/i);

    const partial = await updateCampaignSettings(db, {
      campaign: campaign.id,
      autoImagesEnabled: false,
    });
    expect(partial.autoImagesEnabled).toBe(false);
    expect(partial.allowAnyImageHost).toBe(true);
  }, 60_000);

  it("keeps the PC image guard sticky across role changes and only the user path bypasses it", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Sticky PC", role: "pc" });
    const npc = await createCharacter(db, {
      campaign: campaign.id,
      name: "Sticky NPC",
      role: "npc",
    });
    const store = new LocalMediaStore(mediaDir);
    const image = await sharp({
      create: { width: 2, height: 2, channels: 3, background: { r: 10, g: 11, b: 12 } },
    })
      .png()
      .toBuffer();
    const importPath = join(mediaDir, "sticky.png");
    await writeFile(importPath, image);

    await updateCharacter(db, { campaign: campaign.id, character: pc.id, role: "npc" });
    await expect(
      attachImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        { campaign: campaign.id, entityType: "character", entity: pc.id, imagePath: importPath },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await updateCharacter(db, { campaign: campaign.id, character: npc.id, role: "pc" });
    await expect(
      attachImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        { campaign: campaign.id, entityType: "character", entity: npc.id, imagePath: importPath },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const uploaded = await uploadEntityImage(
      db,
      { mediaStore: store, importDir: mediaDir },
      { campaign: campaign.id, entityType: "character", entity: pc.id, buffer: image },
    );
    await expect(
      removeEntityImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        {
          campaign: campaign.id,
          entityType: "character",
          entity: pc.id,
        },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await removeEntityImage(
      db,
      { mediaStore: store, importDir: mediaDir },
      { campaign: campaign.id, entityType: "character", entity: pc.id },
      undefined,
      true,
    );
    expect(uploaded.id).toBeTruthy();
  }, 60_000);
});
