import {
  imageAttachInputSchema,
  imageRemoveInputSchema,
  type ImageAttachInput,
  type ImageAttribution,
  type ImageEntityType,
  type ImageInfo,
  type ImageRemoveInput,
} from "@roleplay/contracts";
import { and, eq, sql } from "drizzle-orm";
import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { resolve, sep } from "node:path";
import type { Database, Executor } from "../db/client.js";
import { lockMediaReferences, lockMediaStorageKey } from "../db/locks.js";
import { campaigns, characters, factions, items, media, skills } from "../db/schema.js";
import { AppError, badRequest, conflict, notFound } from "../errors.js";
import {
  resolveCampaign,
  resolveCharacter,
  resolveFaction,
  resolveItem,
  resolveSkill,
} from "../resolvers.js";
import { downloadImage, extractImageFromPage } from "../media/download.js";
import {
  MAX_IMAGE_BYTES,
  processImage,
  type ProcessedImage,
  type ProcessedImageKind,
} from "../media/processor.js";
import type { LocalMediaStore, MediaStore } from "../media/store.js";

export interface MediaServiceOptions {
  mediaStore: MediaStore;
  importDir: string;
  /**
   * Default exact hostnames (or `*.example.com`) allowed for agent-origin remote
   * fetches. A campaign with `allowAnyImageHost` skips this list; private and
   * loopback targets remain blocked by the download layer.
   */
  imageAllowedHosts?: string[];
}

interface EntityTarget {
  id: string;
  name: string;
  imageId: string | null;
  role?: "pc" | "npc";
  agentImagesBlocked?: boolean;
}

function isAllowedImageHost(hostname: string, allowed: string[] | undefined): boolean {
  if (!allowed || allowed.length === 0) return false;
  const host = hostname.toLowerCase();
  return allowed.some((entry) =>
    entry.startsWith("*.")
      ? host === entry.slice(2) || host.endsWith(entry.slice(1))
      : host === entry,
  );
}

function assertAllowedRemoteImageHost(value: string, allowed: string[] | undefined): void {
  if (allowed === undefined) return;
  let hostname: string;
  try {
    hostname = new URL(value).hostname.replace(/^\[|\]$/g, "").toLowerCase();
  } catch {
    throw badRequest("Image URL is not a valid URL.");
  }
  if (!isAllowedImageHost(hostname, allowed)) {
    throw new AppError(
      "FORBIDDEN",
      `Remote image host "${hostname}" is not allowed. Add it to ROLEPLAY_IMAGE_ALLOWED_HOSTS, enable "Allow images from any public host" in the campaign settings, or upload the image through the web UI.`,
    );
  }
}

async function resolveTarget(
  db: Database,
  campaignId: string,
  entityType: ImageEntityType,
  ref: string,
): Promise<EntityTarget> {
  if (entityType === "character") {
    const resolved = await resolveCharacter(db, campaignId, ref);
    const [row] = await db
      .select({
        id: characters.id,
        name: characters.name,
        imageId: characters.imageId,
        role: characters.role,
        agentImagesBlocked: characters.agentImagesBlocked,
      })
      .from(characters)
      .where(eq(characters.id, resolved.id))
      .limit(1);
    if (!row) throw notFound("Character", ref);
    return row;
  }
  if (entityType === "faction") {
    const resolved = await resolveFaction(db, campaignId, ref);
    const [row] = await db
      .select({ id: factions.id, name: factions.name, imageId: factions.imageId })
      .from(factions)
      .where(eq(factions.id, resolved.id))
      .limit(1);
    if (!row) throw notFound("Faction", ref);
    return row;
  }
  if (entityType === "item") {
    const resolved = await resolveItem(db, campaignId, ref);
    const [row] = await db
      .select({ id: items.id, name: items.name, imageId: items.imageId })
      .from(items)
      .where(eq(items.id, resolved.id))
      .limit(1);
    if (!row) throw notFound("Item", ref);
    return row;
  }
  const resolved = await resolveSkill(db, campaignId, ref);
  const [row] = await db
    .select({ id: skills.id, name: skills.name, imageId: skills.imageId })
    .from(skills)
    .where(eq(skills.id, resolved.id))
    .limit(1);
  if (!row) throw notFound("Skill", ref);
  return row;
}

async function updateEntityImage(
  db: Executor,
  entityType: ImageEntityType,
  id: string,
  imageId: string | null,
): Promise<void> {
  const now = new Date();
  if (entityType === "character") {
    await db.update(characters).set({ imageId, updatedAt: now }).where(eq(characters.id, id));
    return;
  }
  if (entityType === "faction") {
    await db.update(factions).set({ imageId, updatedAt: now }).where(eq(factions.id, id));
    return;
  }
  if (entityType === "item") {
    await db.update(items).set({ imageId, updatedAt: now }).where(eq(items.id, id));
    return;
  }
  await db.update(skills).set({ imageId, updatedAt: now }).where(eq(skills.id, id));
}

function kindForEntity(entityType: ImageEntityType): ProcessedImageKind {
  if (entityType === "character") return "portrait";
  if (entityType === "faction") return "emblem";
  return "icon";
}

export function toImageAttribution(
  row: typeof media.$inferSelect | undefined,
): ImageAttribution | null {
  if (!row) return null;
  return {
    origin: row.origin,
    sourceUrl: row.sourceUrl,
    sourcePage: row.sourcePage,
    credit: row.credit,
  };
}

export function toImageInfo(row: typeof media.$inferSelect): ImageInfo {
  const variants: Record<string, string> = {};
  for (const [variant, _path] of Object.entries(row.variants)) {
    variants[variant] = `/media/${row.id}/${variant}`;
  }
  return {
    id: row.id,
    kind: row.kind,
    origin: row.origin,
    width: row.width,
    height: row.height,
    variants,
    sourceUrl: row.sourceUrl,
    sourcePage: row.sourcePage,
    credit: row.credit,
  };
}

async function pruneIfUnreferenced(db: Executor, mediaId: string): Promise<string | null> {
  const [characterRef] = await db
    .select({ id: characters.id })
    .from(characters)
    .where(eq(characters.imageId, mediaId))
    .limit(1);
  const [factionRef] = await db
    .select({ id: factions.id })
    .from(factions)
    .where(eq(factions.imageId, mediaId))
    .limit(1);
  const [itemRef] = await db
    .select({ id: items.id })
    .from(items)
    .where(eq(items.imageId, mediaId))
    .limit(1);
  const [skillRef] = await db
    .select({ id: skills.id })
    .from(skills)
    .where(eq(skills.imageId, mediaId))
    .limit(1);
  if (characterRef || factionRef || itemRef || skillRef) return null;

  const [row] = await db.select().from(media).where(eq(media.id, mediaId)).limit(1);
  if (!row) return null;
  await db.delete(media).where(eq(media.id, mediaId));
  return `${row.kind}/${row.sha256.slice(0, 2)}/${row.sha256}`;
}

async function removeUnreferencedDirectory(
  db: Database,
  mediaStore: MediaStore,
  storageKey: string,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    await lockMediaStorageKey(tx, storageKey);
    const [row] = await tx
      .select({ id: media.id })
      .from(media)
      .where(eq(media.storageKey, storageKey))
      .limit(1);
    if (row) return false;
    await mediaStore.removeDirectory(storageKey);
    return true;
  });
}

const MAX_MEDIA_BYTES = 512 * 1024 * 1024;

async function totalMediaBytes(db: Executor): Promise<number> {
  const [row] = await db
    .select({
      bytes: sql<number>`coalesce(sum(${media.byteSize}), 0)::bigint`,
    })
    .from(media);
  return Number(row?.bytes ?? 0);
}

async function writeVariants(
  mediaStore: MediaStore,
  variants: Record<string, string>,
  processed: ProcessedImage["variants"],
): Promise<void> {
  for (const variant of ["full", "card", "thumb"] as const) {
    await mediaStore.put(variants[variant]!, processed[variant]);
  }
}

async function variantsExist(
  mediaStore: MediaStore,
  variants: Record<string, string>,
): Promise<boolean> {
  const paths = Object.values(variants);
  if (paths.length === 0) return false;
  return (await Promise.all(paths.map((path) => mediaStore.exists(path)))).every(Boolean);
}

async function persistImage(
  db: Database,
  mediaStore: MediaStore,
  entityType: ImageEntityType,
  target: EntityTarget,
  input: {
    buffer: Buffer;
    origin: "upload" | "agent_search" | "generated";
    sourceUrl?: string | null;
    sourcePage?: string | null;
    credit?: string | null;
    query?: string | null;
  },
): Promise<ImageInfo> {
  const kind = kindForEntity(entityType);
  let processed: ProcessedImage;
  try {
    processed = await processImage(input.buffer, kind);
  } catch (error) {
    throw badRequest(
      `Image could not be processed: ${error instanceof Error ? error.message : "unknown error"}`,
    );
  }
  const base = `${kind}/${processed.sha256.slice(0, 2)}/${processed.sha256}`;
  const variants: Record<string, string> = {};
  for (const variant of ["full", "card", "thumb"] as const) {
    variants[variant] = `${base}/${variant}.webp`;
  }

  const [alreadyStored] = await db
    .select()
    .from(media)
    .where(and(eq(media.sha256, processed.sha256), eq(media.kind, kind)))
    .limit(1);

  let row = alreadyStored;
  if (row) {
    // A previous prune or manual cleanup may have left the row without files.
    // Rewrite the variants instead of serving broken image URLs.
    if (!(await variantsExist(mediaStore, row.variants))) {
      const current = row;
      await db.transaction(async (tx) => {
        await lockMediaReferences(tx);
        await lockMediaStorageKey(tx, current.storageKey);
        const [still] = await tx.select().from(media).where(eq(media.id, current.id)).limit(1);
        if (!still)
          throw badRequest("The image record changed while it was being repaired; retry.");
        await writeVariants(mediaStore, variants, processed.variants);
      });
    }
  }
  if (!row) {
    row = await db.transaction(async (tx) => {
      // Same-content uploads and prune removal share this key lock. The quota
      // lock is taken after the slow disk writes, so it only covers the sum
      // and insert rather than blocking unrelated uploads during I/O.
      await lockMediaStorageKey(tx, base);
      const [existing] = await tx
        .select()
        .from(media)
        .where(and(eq(media.sha256, processed.sha256), eq(media.kind, kind)))
        .limit(1);
      if (existing) return existing;

      // The storage-key lock above serializes every write for this content
      // hash, so a failed attempt can safely remove its own files without
      // deleting a concurrent winner's variants. ADR 0016 removed catch-block
      // deletion before this lock existed.
      try {
        await writeVariants(mediaStore, variants, processed.variants);

        // Serialize quota checks and inserts across web/MCP processes. The
        // lock is transaction-scoped, so a failed insert releases it
        // automatically.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext('roleplay_media_quota'))`);
        const usedBytes = await totalMediaBytes(tx);
        if (usedBytes + processed.byteSize > MAX_MEDIA_BYTES) {
          throw badRequest("Media storage limit (512 MB) reached.");
        }

        const [created] = await tx
          .insert(media)
          .values({
            sha256: processed.sha256,
            storageKey: base,
            kind,
            origin: input.origin,
            mimeType: processed.mimeType,
            width: processed.width,
            height: processed.height,
            byteSize: processed.byteSize,
            variants,
            sourceUrl: input.sourceUrl ?? null,
            sourcePage: input.sourcePage ?? null,
            credit: input.credit ?? null,
            query: input.query ?? null,
            fetchedAt: input.origin === "agent_search" ? new Date() : null,
          })
          .returning();
        if (!created) throw badRequest("Image record could not be created.");
        return created;
      } catch (error) {
        // Best effort: never mask the original failure. No media row can
        // reference this storage key while we hold its advisory lock.
        await mediaStore.removeDirectory(base).catch(() => undefined);
        throw error;
      }
    });
  }

  const previousImageId = target.imageId;
  const previousDirectory = await db.transaction(async (tx) => {
    await lockMediaReferences(tx);
    const [still] = await tx
      .select({ id: media.id })
      .from(media)
      .where(eq(media.id, row.id))
      .limit(1);
    if (!still) {
      throw conflict("The image was pruned before it could be attached; retry.");
    }
    if (input.sourceUrl || input.sourcePage || input.credit || input.query) {
      await tx
        .update(media)
        .set({
          sourceUrl: sql`coalesce(${media.sourceUrl}, ${input.sourceUrl ?? null})`,
          sourcePage: sql`coalesce(${media.sourcePage}, ${input.sourcePage ?? null})`,
          credit: sql`coalesce(${media.credit}, ${input.credit ?? null})`,
          query: sql`coalesce(${media.query}, ${input.query ?? null})`,
        })
        .where(eq(media.id, row.id));
    }
    await updateEntityImage(tx, entityType, target.id, row.id);
    if (previousImageId && previousImageId !== row.id) {
      return pruneIfUnreferenced(tx, previousImageId);
    }
    return null;
  });
  if (previousDirectory) {
    await removeUnreferencedDirectory(db, mediaStore, previousDirectory);
  }
  return toImageInfo(row);
}

async function readImportFile(importDir: string, imagePath: string): Promise<Buffer> {
  const root = await realpath(resolve(importDir));
  const target = await realpath(resolve(imagePath));
  if (target !== root && !target.startsWith(`${root}${sep}`)) {
    throw badRequest("Image path must be inside ROLEPLAY_IMPORT_DIR.");
  }
  const handle = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await handle.stat();
    if (info.size > MAX_IMAGE_BYTES) throw badRequest("Image is larger than 20 MB.");
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

export async function attachImage(
  db: Database,
  options: MediaServiceOptions,
  input: ImageAttachInput,
  defaultRef?: string,
): Promise<ImageInfo> {
  const parsed = imageAttachInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const [campaignRow] = await db
    .select({
      autoImagesEnabled: campaigns.autoImagesEnabled,
      allowAnyImageHost: campaigns.allowAnyImageHost,
    })
    .from(campaigns)
    .where(eq(campaigns.id, campaign.id))
    .limit(1);
  if (campaignRow && !campaignRow.autoImagesEnabled) {
    throw new AppError(
      "FORBIDDEN",
      "Automatic agent art is disabled for this campaign; the user can enable it in Settings.",
    );
  }
  const allowedHosts = campaignRow?.allowAnyImageHost
    ? undefined
    : (options.imageAllowedHosts ?? []);
  const target = await resolveTarget(db, campaign.id, parsed.entityType, parsed.entity);
  if (target.agentImagesBlocked || target.role === "pc") {
    throw new AppError(
      "FORBIDDEN",
      "Player character images are managed by the user through the web UI upload.",
    );
  }

  let buffer: Buffer;
  let origin: "agent_search" | "generated";
  let sourceUrl = parsed.sourceUrl ?? null;
  let sourcePage: string | null = null;

  try {
    if (parsed.imagePath) {
      buffer = await readImportFile(options.importDir, parsed.imagePath);
      origin = "generated";
    } else {
      origin = "agent_search";
      if (parsed.pageUrl) {
        assertAllowedRemoteImageHost(parsed.pageUrl, allowedHosts);
        const imageUrl = await extractImageFromPage(parsed.pageUrl, {
          allowedHosts,
        });
        assertAllowedRemoteImageHost(imageUrl, allowedHosts);
        sourcePage = parsed.pageUrl;
        sourceUrl ??= imageUrl;
        buffer = await downloadImage(imageUrl, {
          allowedHosts,
        });
      } else if (parsed.imageUrl) {
        assertAllowedRemoteImageHost(parsed.imageUrl, allowedHosts);
        sourceUrl ??= parsed.imageUrl;
        buffer = await downloadImage(parsed.imageUrl, {
          allowedHosts,
        });
      } else {
        throw badRequest("Provide imageUrl, pageUrl or imagePath.");
      }
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw badRequest(
      `Image could not be downloaded: ${error instanceof Error ? error.message : "unknown error"}`,
    );
  }

  return persistImage(db, options.mediaStore, parsed.entityType, target, {
    buffer,
    origin,
    sourceUrl,
    sourcePage,
    credit: parsed.credit ?? null,
    query: parsed.query ?? null,
  });
}

export async function uploadEntityImage(
  db: Database,
  options: MediaServiceOptions,
  input: {
    campaign: string;
    entityType: ImageEntityType;
    entity: string;
    buffer: Buffer;
    credit?: string | null;
  },
  defaultRef?: string,
): Promise<ImageInfo> {
  const campaign = await resolveCampaign(db, input.campaign, defaultRef);
  const target = await resolveTarget(db, campaign.id, input.entityType, input.entity);
  if (input.buffer.byteLength > MAX_IMAGE_BYTES) {
    throw badRequest("Image is larger than 20 MB.");
  }
  return persistImage(db, options.mediaStore, input.entityType, target, {
    buffer: input.buffer,
    origin: "upload",
    credit: input.credit ?? null,
  });
}

export async function removeEntityImage(
  db: Database,
  options: MediaServiceOptions,
  input: ImageRemoveInput,
  defaultRef?: string,
  allowPc = false,
): Promise<void> {
  const parsed = imageRemoveInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const target = await resolveTarget(db, campaign.id, parsed.entityType, parsed.entity);
  if ((target.agentImagesBlocked || target.role === "pc") && !allowPc) {
    throw new AppError(
      "FORBIDDEN",
      "Player character images are managed by the user through the web UI.",
    );
  }
  const imageId = target.imageId;
  if (!imageId) return;
  const directory = await db.transaction(async (tx) => {
    await lockMediaReferences(tx);
    await updateEntityImage(tx, parsed.entityType, target.id, null);
    return pruneIfUnreferenced(tx, imageId);
  });
  if (directory) {
    await removeUnreferencedDirectory(db, options.mediaStore, directory);
  }
}

export async function pruneOrphanedMedia(
  db: Database,
  mediaStore: MediaStore,
  options: { graceMs?: number } = {},
): Promise<number> {
  const graceMs = options.graceMs ?? 60 * 60 * 1000;
  const now = Date.now();
  const withinGrace = (timestamp: Date): boolean =>
    graceMs > 0 && now - timestamp.getTime() < graceMs;
  const directoriesToRemove: string[] = [];
  let removed = 0;

  // Serialize reference checks with image assignment/removal. New rows are
  // also protected by the age grace period: a row is inserted before its
  // entity reference is attached, so deleting it immediately would race an
  // in-flight upload even with the advisory lock held.
  await db.transaction(async (tx) => {
    await lockMediaReferences(tx);

    const orphanRows = await tx
      .select({
        id: media.id,
        kind: media.kind,
        sha256: media.sha256,
        createdAt: media.createdAt,
      })
      .from(media)
      .where(
        sql`${media.id} not in (
          select image_id from ${characters} where image_id is not null
          union
          select image_id from ${factions} where image_id is not null
          union
          select image_id from ${items} where image_id is not null
          union
          select image_id from ${skills} where image_id is not null
        )`,
      );
    for (const row of orphanRows) {
      if (withinGrace(row.createdAt)) continue;
      await tx.delete(media).where(eq(media.id, row.id));
      directoriesToRemove.push(`${row.kind}/${row.sha256.slice(0, 2)}/${row.sha256}`);
      removed += 1;
    }

    // Remove old rows whose files disappeared out-of-band. Recent rows are
    // skipped because a concurrent upload may be rewriting missing variants.
    const remainingRows = await tx.select().from(media);
    for (const row of remainingRows) {
      if (withinGrace(row.createdAt)) continue;
      const paths = Object.values(row.variants);
      const exists =
        paths.length > 0 &&
        (await Promise.all(paths.map((path) => mediaStore.exists(path)))).every(Boolean);
      if (!exists) {
        await tx.delete(media).where(eq(media.id, row.id));
        directoriesToRemove.push(row.storageKey);
        removed += 1;
      }
    }
  });

  for (const directory of directoriesToRemove) {
    await removeUnreferencedDirectory(db, mediaStore, directory);
  }

  if (mediaStore.listDirectories) {
    const knownKeys = new Set(
      (await db.select({ storageKey: media.storageKey }).from(media)).map((row) => row.storageKey),
    );
    for (const directory of await mediaStore.listDirectories()) {
      if (knownKeys.has(directory.path)) continue;
      // Do not delete a directory that an in-flight upload just wrote but has
      // not inserted into `media` yet.
      if (withinGrace(directory.modifiedAt)) continue;
      if (await removeUnreferencedDirectory(db, mediaStore, directory.path)) removed += 1;
    }
  }
  return removed;
}

export async function getMediaFile(
  db: Database,
  mediaStore: LocalMediaStore | MediaStore,
  mediaId: string,
  variant: string,
): Promise<{ data: Buffer; contentType: string; etag: string } | null> {
  const [row] = await db.select().from(media).where(eq(media.id, mediaId)).limit(1);
  if (!row) return null;
  const path = row.variants[variant];
  if (!path) return null;
  let data: Buffer;
  try {
    data = await mediaStore.get(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  return {
    data,
    contentType: row.mimeType,
    etag: `"${row.sha256}-${variant}"`,
  };
}
