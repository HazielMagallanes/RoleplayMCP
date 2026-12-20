import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  LocalMediaStore,
  createCampaign,
  createCharacter,
  getCharacterById,
  media,
  uploadEntityImage,
  type MediaStore,
} from "@roleplay/core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openSuiteDatabase, type SuiteDatabase } from "../support/database.js";

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAFklEQVQYlWMQkdP4TwxmGFUoQtfgAQBnLYbFEKfWTwAAAABJRU5ErkJggg==",
  "base64",
);

interface FaultingStore extends MediaStore {
  listDirectories: () => Promise<{ path: string; modifiedAt: Date }[]>;
}

function faultyStore(root: string, failOnPut: number): FaultingStore {
  const local = new LocalMediaStore(root);
  let puts = 0;
  return {
    resolvePath: (relativePath) => local.resolvePath(relativePath),
    get: (relativePath) => local.get(relativePath),
    exists: (relativePath) => local.exists(relativePath),
    remove: (relativePath) => local.remove(relativePath),
    removeDirectory: (relativePath) => local.removeDirectory(relativePath),
    listDirectories: () => local.listDirectories(),
    put: async (relativePath, data) => {
      puts += 1;
      if (puts === failOnPut) throw new Error("simulated disk full");
      await local.put(relativePath, data);
    },
  };
}

let suite: SuiteDatabase;
let workDir: string;

beforeAll(async () => {
  suite = await openSuiteDatabase();
  workDir = await mkdtemp(join(tmpdir(), "roleplay-storage-faults-"));
});

afterAll(async () => {
  await suite.close();
  await rm(workDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await suite.reset();
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
  workDir = await mkdtemp(join(tmpdir(), "roleplay-storage-faults-"));
});

describe("media storage fault recovery", () => {
  it("cleans partial variants after a mid-write disk failure and allows a clean retry", async () => {
    const db = suite.handle.db;
    const campaign = await createCampaign(db, { name: "Fault Crown" });
    const pc = await createCharacter(db, {
      campaign: campaign.id,
      name: "Kael",
      role: "pc",
    });
    const failing = faultyStore(join(workDir, "faulty"), 2);

    await expect(
      uploadEntityImage(
        db,
        { mediaStore: failing, importDir: workDir },
        {
          campaign: campaign.id,
          entityType: "character",
          entity: pc.id,
          buffer: TINY_PNG,
        },
      ),
    ).rejects.toThrow(/simulated disk full/);

    expect(await failing.listDirectories()).toEqual([]);
    expect(await db.select({ id: media.id }).from(media)).toHaveLength(0);
    const afterFailure = await getCharacterById(db, campaign.id, pc.id);
    expect(afterFailure.imageUrl).toBeNull();

    const healthy = new LocalMediaStore(join(workDir, "healthy"));
    const uploaded = await uploadEntityImage(
      db,
      { mediaStore: healthy, importDir: workDir },
      {
        campaign: campaign.id,
        entityType: "character",
        entity: pc.id,
        buffer: TINY_PNG,
      },
    );
    expect(uploaded.width).toBeGreaterThan(0);
    expect(await db.select({ id: media.id }).from(media)).toHaveLength(1);
    const afterRetry = await getCharacterById(db, campaign.id, pc.id);
    expect(afterRetry.imageUrl).toContain(`/media/${uploaded.id}/`);
  }, 30_000);
});
