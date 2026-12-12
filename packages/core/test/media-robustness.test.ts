import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import {
  AppError,
  LocalMediaStore,
  createCampaign,
  createCharacter,
  getMediaFile,
  pruneOrphanedMedia,
  uploadEntityImage,
} from "../src/index.js";
import { media } from "../src/db/schema.js";
import { startTestDatabase, type TestDatabase } from "./test-db.js";

let testDb: TestDatabase;
let mediaDir: string;
let mediaStore: LocalMediaStore;

beforeAll(async () => {
  testDb = await startTestDatabase();
  mediaDir = await mkdtemp(join(tmpdir(), "roleplay-media-robustness-"));
  mediaStore = new LocalMediaStore(mediaDir);
}, 120_000);

afterAll(async () => {
  await testDb.stop();
  await rm(mediaDir, { recursive: true, force: true });
}, 60_000);

beforeEach(async () => {
  await testDb.reset();
}, 30_000);

async function imageBuffer() {
  return sharp({
    create: {
      width: 200,
      height: 300,
      channels: 4,
      background: { r: 30, g: 60, b: 90, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
}

describe("media robustness", () => {
  it("does not turn database failures into client validation errors", async () => {
    const campaign = await createCampaign(testDb.handle.db, { name: "Media Crown" });
    const pc = await createCharacter(testDb.handle.db, {
      campaign: campaign.id,
      name: "Kael",
      role: "pc",
    });
    let selects = 0;
    const databaseError = Object.assign(new Error("canceling statement due to lock timeout"), {
      code: "55P03",
      cause: { code: "55P03" },
    });
    const flakyDb = new Proxy(testDb.handle.db, {
      get(target, property, receiver) {
        if (property === "select") {
          return (...args: Parameters<typeof target.select>) => {
            selects += 1;
            if (selects === 4) throw databaseError;
            return (target.select as (...selectArgs: unknown[]) => unknown)(...args);
          };
        }
        return Reflect.get(target, property, receiver) as unknown;
      },
    });

    const error = await uploadEntityImage(
      flakyDb,
      { mediaStore, importDir: mediaDir },
      {
        campaign: campaign.id,
        entityType: "character",
        entity: pc.id,
        buffer: await imageBuffer(),
      },
    ).catch((caught: unknown) => caught);

    expect(error).not.toBeInstanceOf(AppError);
    expect(error).toBe(databaseError);
  });

  it("rewrites missing variants when reusing a stored media row", async () => {
    const campaign = await createCampaign(testDb.handle.db, { name: "Media Crown" });
    const pc = await createCharacter(testDb.handle.db, {
      campaign: campaign.id,
      name: "Kael",
      role: "pc",
    });
    const buffer = await imageBuffer();
    const first = await uploadEntityImage(
      testDb.handle.db,
      { mediaStore, importDir: mediaDir },
      { campaign: campaign.id, entityType: "character", entity: pc.id, buffer },
    );
    const cardPath = first.variants.card;
    expect(cardPath).toBeTruthy();
    const [row] = await testDb.handle.db
      .select({ variants: media.variants })
      .from(media)
      .where(eq(media.id, first.id))
      .limit(1);
    await mediaStore.remove(row!.variants.card!);

    const second = await uploadEntityImage(
      testDb.handle.db,
      { mediaStore, importDir: mediaDir },
      { campaign: campaign.id, entityType: "character", entity: pc.id, buffer },
    );
    expect(second.id).toBe(first.id);
    const file = await getMediaFile(testDb.handle.db, mediaStore, second.id, "card");
    expect(file).not.toBeNull();
    expect(file?.data.byteLength).toBeGreaterThan(0);
  });

  it("fills missing attribution when the same content is reused", async () => {
    const campaign = await createCampaign(testDb.handle.db, { name: "Media Crown" });
    const pc = await createCharacter(testDb.handle.db, {
      campaign: campaign.id,
      name: "Kael",
      role: "pc",
    });
    const npc = await createCharacter(testDb.handle.db, {
      campaign: campaign.id,
      name: "Mira",
      role: "npc",
    });
    const buffer = await imageBuffer();
    const first = await uploadEntityImage(
      testDb.handle.db,
      { mediaStore, importDir: mediaDir },
      { campaign: campaign.id, entityType: "character", entity: pc.id, buffer },
    );
    await uploadEntityImage(
      testDb.handle.db,
      { mediaStore, importDir: mediaDir },
      {
        campaign: campaign.id,
        entityType: "character",
        entity: npc.id,
        buffer,
        credit: "Example Artist",
      },
    );

    const [row] = await testDb.handle.db
      .select({ credit: media.credit })
      .from(media)
      .where(eq(media.id, first.id))
      .limit(1);
    expect(row?.credit).toBe("Example Artist");
  });

  it("keeps recent unreferenced media inside the prune grace period", async () => {
    const [row] = await testDb.handle.db
      .insert(media)
      .values({
        sha256: "a".repeat(64),
        storageKey: "portrait/aa/grace-test",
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

    const recentRemoved = await pruneOrphanedMedia(testDb.handle.db, mediaStore);
    expect(recentRemoved).toBe(0);
    expect(await testDb.handle.db.select().from(media).where(eq(media.id, row!.id))).toHaveLength(
      1,
    );

    await testDb.handle.db
      .update(media)
      .set({ createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000) })
      .where(eq(media.id, row!.id));
    const oldRemoved = await pruneOrphanedMedia(testDb.handle.db, mediaStore);
    expect(oldRemoved).toBeGreaterThanOrEqual(1);
    expect(await testDb.handle.db.select().from(media).where(eq(media.id, row!.id))).toHaveLength(
      0,
    );
  });
});
