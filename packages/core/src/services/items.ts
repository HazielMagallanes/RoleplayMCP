import {
  MAX_INVENTORY_QUANTITY,
  inventoryAddInputSchema,
  inventoryRemoveInputSchema,
  itemCreateInputSchema,
  itemUpdateInputSchema,
  type InventoryAddInput,
  type InventoryEntry,
  type InventoryRemoveInput,
  type ItemCreateInput,
  type ItemPage,
  type ItemUpdateInput,
  type ItemView,
} from "@roleplay/contracts";
import { and, asc, eq, gt, ilike, inArray, or, sql } from "drizzle-orm";
import type { Database } from "../db/client.js";
import { lockCampaign } from "../db/locks.js";
import { characters, inventory, items, media } from "../db/schema.js";
import { badRequest, notFound } from "../errors.js";
import { toImageAttribution } from "./media.js";
import { mediaUrl } from "../media/urls.js";
import { resolveCampaign, resolveCharacter, resolveItem } from "../resolvers.js";
import {
  capRows,
  containsPattern,
  decodeKeysetCursor,
  encodeKeysetCursor,
  previewText,
} from "../utils.js";

export type { ItemView };

export async function createItem(
  db: Database,
  input: ItemCreateInput,
  defaultRef?: string,
): Promise<ItemView> {
  const parsed = itemCreateInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const [row] = await db
    .insert(items)
    .values({
      campaignId: campaign.id,
      name: parsed.name,
      description: parsed.description ?? null,
      type: parsed.type ?? null,
      rarity: parsed.rarity,
      icon: parsed.icon,
      modifiers: parsed.modifiers,
      lore: parsed.lore ?? null,
    })
    .returning();
  if (!row) throw badRequest("Item could not be created.");
  return {
    id: row.id,
    name: row.name,
    icon: row.icon,
    type: row.type,
    rarity: row.rarity,
    description: row.description,
    lore: row.lore,
    modifiers: row.modifiers,
    imageUrl: mediaUrl(row.imageId, "card"),
    imageAttribution: null,
    holders: [],
  };
}

export async function updateItem(
  db: Database,
  input: ItemUpdateInput,
  defaultRef?: string,
): Promise<ItemView> {
  const parsed = itemUpdateInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const item = await resolveItem(db, campaign.id, parsed.item);
  const [row] = await db
    .update(items)
    .set({
      ...(parsed.name !== undefined ? { name: parsed.name } : {}),
      ...(parsed.description !== undefined ? { description: parsed.description } : {}),
      ...(parsed.type !== undefined ? { type: parsed.type } : {}),
      ...(parsed.rarity !== undefined ? { rarity: parsed.rarity } : {}),
      ...(parsed.icon !== undefined ? { icon: parsed.icon } : {}),
      ...(parsed.modifiers !== undefined ? { modifiers: parsed.modifiers } : {}),
      ...(parsed.lore !== undefined ? { lore: parsed.lore } : {}),
      updatedAt: new Date(),
    })
    .where(eq(items.id, item.id))
    .returning();
  if (!row) throw notFound("Item", parsed.item);
  const views = await getItemViews(db, campaign.id, [row.id]);
  const view = views[0];
  if (!view) throw notFound("Item", parsed.item);
  return view;
}

export async function getItemViews(
  db: Database,
  campaignId: string,
  itemIds?: string[],
  options: { maxTextChars?: number } = {},
): Promise<ItemView[]> {
  const conditions = [eq(items.campaignId, campaignId)];
  if (itemIds) {
    if (itemIds.length === 0) return [];
    conditions.push(inArray(items.id, itemIds));
  }
  const rows = await db
    .select()
    .from(items)
    .where(and(...conditions))
    .orderBy(asc(items.name), asc(items.id))
    .limit(2000);
  if (rows.length === 0) return [];
  const imageIds = rows
    .map((row) => row.imageId)
    .filter((imageId): imageId is string => Boolean(imageId));
  const [holderRowsRaw, imageRows] = await Promise.all([
    db
      .select({
        itemId: inventory.itemId,
        characterId: characters.id,
        characterName: characters.name,
        quantity: inventory.quantity,
        equipped: inventory.equipped,
      })
      .from(inventory)
      .innerJoin(characters, eq(characters.id, inventory.characterId))
      .where(
        inArray(
          inventory.itemId,
          rows.map((row) => row.id),
        ),
      )
      .orderBy(asc(characters.name), asc(inventory.itemId))
      .limit(5001),
    imageIds.length > 0
      ? db.select().from(media).where(inArray(media.id, imageIds))
      : Promise.resolve([]),
  ]);
  const imageById = new Map(imageRows.map((row) => [row.id, row]));
  const holderRows = holderRowsRaw.slice(0, 5000);
  const holderTruncated = holderRowsRaw.length > 5000;
  return rows.map((row) => {
    const truncated: string[] = holderTruncated ? ["holders"] : [];
    const description =
      options.maxTextChars === undefined
        ? row.description
        : previewText(row.description, options.maxTextChars);
    const lore =
      options.maxTextChars === undefined ? row.lore : previewText(row.lore, options.maxTextChars);
    if (description !== row.description) truncated.push("description");
    if (lore !== row.lore) truncated.push("lore");
    return {
      id: row.id,
      name: row.name,
      icon: row.icon,
      type: row.type,
      rarity: row.rarity,
      description,
      lore,
      modifiers: row.modifiers,
      imageUrl: mediaUrl(row.imageId, "card"),
      imageAttribution: toImageAttribution(row.imageId ? imageById.get(row.imageId) : undefined),
      holders: holderRows
        .filter((holder) => holder.itemId === row.id)
        .map((holder) => ({
          characterId: holder.characterId,
          characterName: holder.characterName,
          quantity: holder.quantity,
          equipped: holder.equipped,
        })),
      ...(truncated.length > 0 ? { truncated } : {}),
    };
  });
}

export interface ItemListInput {
  campaign?: string;
  q?: string;
  type?: string;
  rarity?: string;
  limit?: number;
  cursor?: string;
}

export async function listItemPage(
  db: Database,
  input: ItemListInput,
  defaultRef?: string,
): Promise<ItemPage> {
  const campaign = await resolveCampaign(db, input.campaign, defaultRef);
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 200);
  const conditions = [eq(items.campaignId, campaign.id)];
  if (input.q?.trim()) {
    const needle = containsPattern(input.q.trim());
    conditions.push(or(ilike(items.name, needle), ilike(items.description, needle))!);
  }
  if (input.type?.trim()) {
    conditions.push(sql`lower(${items.type}) = ${input.type.trim().toLowerCase()}`);
  }
  if (input.rarity?.trim()) {
    conditions.push(sql`lower(${items.rarity}) = ${input.rarity.trim().toLowerCase()}`);
  }
  const cursor = input.cursor ? decodeKeysetCursor(input.cursor) : null;
  if (input.cursor && !cursor) throw badRequest("Invalid cursor.");
  if (cursor) {
    conditions.push(
      or(gt(items.name, cursor.name), and(eq(items.name, cursor.name), gt(items.id, cursor.id)))!,
    );
  }
  const rows = await db
    .select({ id: items.id, name: items.name })
    .from(items)
    .where(and(...conditions))
    .orderBy(asc(items.name), asc(items.id))
    .limit(limit + 1);
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const views = await getItemViews(
    db,
    campaign.id,
    pageRows.map((row) => row.id),
    { maxTextChars: 4_000 },
  );
  const last = pageRows.at(-1);
  return {
    items: views,
    nextCursor: hasMore && last ? encodeKeysetCursor(last) : null,
  };
}

export async function getCharacterInventory(
  db: Database,
  characterId: string,
  truncated: string[] = [],
): Promise<InventoryEntry[]> {
  const rows = await db
    .select({
      itemId: items.id,
      name: items.name,
      icon: items.icon,
      type: items.type,
      rarity: items.rarity,
      imageId: items.imageId,
      quantity: inventory.quantity,
      equipped: inventory.equipped,
      notes: inventory.notes,
    })
    .from(inventory)
    .innerJoin(items, eq(items.id, inventory.itemId))
    .where(eq(inventory.characterId, characterId))
    .orderBy(asc(items.name))
    .limit(501);
  return capRows(rows, 500, "inventory", truncated).map((row) => ({
    itemId: row.itemId,
    name: row.name,
    icon: row.icon,
    type: row.type,
    rarity: row.rarity,
    quantity: row.quantity,
    equipped: row.equipped,
    notes: row.notes,
    imageUrl: mediaUrl(row.imageId, "card"),
  }));
}

export async function addInventory(
  db: Database,
  input: InventoryAddInput,
  defaultRef?: string,
): Promise<InventoryEntry[]> {
  const parsed = inventoryAddInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const character = await resolveCharacter(db, campaign.id, parsed.character);
  const item = await resolveItem(db, campaign.id, parsed.item);

  await db.transaction(async (tx) => {
    await lockCampaign(tx, campaign.id);
    const [existing] = await tx
      .select({ quantity: inventory.quantity })
      .from(inventory)
      .where(and(eq(inventory.characterId, character.id), eq(inventory.itemId, item.id)))
      .limit(1);
    if ((existing?.quantity ?? 0) + parsed.quantity > MAX_INVENTORY_QUANTITY) {
      throw badRequest(`Inventory quantity cannot exceed ${MAX_INVENTORY_QUANTITY}.`);
    }
    await tx
      .insert(inventory)
      .values({
        characterId: character.id,
        itemId: item.id,
        quantity: parsed.quantity,
        equipped: parsed.equipped ?? false,
        notes: parsed.notes ?? null,
      })
      .onConflictDoUpdate({
        target: [inventory.characterId, inventory.itemId],
        set: {
          quantity: sql`least(${inventory.quantity} + ${parsed.quantity}, ${MAX_INVENTORY_QUANTITY})`,
          ...(parsed.equipped !== undefined ? { equipped: parsed.equipped } : {}),
          ...(parsed.notes !== undefined ? { notes: parsed.notes } : {}),
          updatedAt: new Date(),
        },
      });
    await tx
      .update(characters)
      .set({ updatedAt: new Date() })
      .where(eq(characters.id, character.id));
  });

  return getCharacterInventory(db, character.id);
}

export async function removeInventory(
  db: Database,
  input: InventoryRemoveInput,
  defaultRef?: string,
): Promise<InventoryEntry[]> {
  const parsed = inventoryRemoveInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const character = await resolveCharacter(db, campaign.id, parsed.character);
  const item = await resolveItem(db, campaign.id, parsed.item);
  const target = and(eq(inventory.characterId, character.id), eq(inventory.itemId, item.id));

  await db.transaction(async (tx) => {
    await lockCampaign(tx, campaign.id);
    const [current] = await tx
      .select({ id: inventory.id, quantity: inventory.quantity })
      .from(inventory)
      .where(target)
      .for("update")
      .limit(1);
    if (!current) throw notFound("Inventory entry", parsed.item);
    if (parsed.quantity === undefined || parsed.quantity === current.quantity) {
      await tx.delete(inventory).where(eq(inventory.id, current.id));
      await tx
        .update(characters)
        .set({ updatedAt: new Date() })
        .where(eq(characters.id, character.id));
      return;
    }
    if (parsed.quantity > current.quantity) {
      throw badRequest(`Cannot remove ${parsed.quantity}; only ${current.quantity} in the stack.`);
    }
    await tx
      .update(inventory)
      .set({
        quantity: current.quantity - parsed.quantity,
        updatedAt: new Date(),
      })
      .where(eq(inventory.id, current.id));
    await tx
      .update(characters)
      .set({ updatedAt: new Date() })
      .where(eq(characters.id, character.id));
  });

  return getCharacterInventory(db, character.id);
}
