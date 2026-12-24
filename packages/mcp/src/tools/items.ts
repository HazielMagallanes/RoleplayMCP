import {
  MAX_SEARCH_QUERY_LENGTH,
  inventoryAddInputSchema,
  inventoryRemoveInputSchema,
  itemCreateInputSchema,
  itemUpdateInputSchema,
  referenceSchema,
} from "@roleplay/contracts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  addInventory,
  createItem,
  getCharacterInventory,
  listItemPage,
  removeInventory,
  resolveCampaign,
  resolveCharacter,
  updateItem,
} from "@roleplay/core";
import { z } from "zod";
import type { ToolContext } from "../context.js";
import { guarded, ok } from "./helpers.js";

export function registerItemTools(server: McpServer, context: ToolContext): void {
  server.registerTool(
    "item_create",
    {
      title: "Create item",
      description:
        "Create a campaign item with type, rarity, emoji icon, modifiers and lore. New items without art should get an image via image search + image_attach.",
      inputSchema: itemCreateInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "item_create", async () => {
        const item = await createItem(context.db, args, context.config.defaultCampaign);
        return ok(`Created item "${item.name}". Image is missing: search and attach one.`, {
          item,
          imageAction: {
            status: "missing",
            suggestedQuery: `${item.name}, ${item.type ?? ""} ${item.rarity} item icon, game art, no text`,
            attachWith: "image_attach",
          },
        });
      }),
  );

  server.registerTool(
    "item_update",
    {
      title: "Update item",
      description: "Update an item's name, description, type, rarity, icon, modifiers or lore.",
      inputSchema: itemUpdateInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "item_update", async () => {
        const item = await updateItem(context.db, args, context.config.defaultCampaign);
        return ok(`Updated item "${item.name}".`, item);
      }),
  );

  server.registerTool(
    "item_list",
    {
      title: "List items",
      description: "List campaign items with their holders, filters by text, type and rarity.",
      inputSchema: z.object({
        campaign: referenceSchema.optional(),
        q: z.string().max(MAX_SEARCH_QUERY_LENGTH).optional(),
        type: z.string().optional(),
        rarity: z.string().optional(),
        limit: z.number().int().min(1).max(200).optional(),
        cursor: z.string().max(512).optional(),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "item_list", async () => {
        const page = await listItemPage(
          context.db,
          {
            ...(args.campaign ? { campaign: args.campaign } : {}),
            ...(args.q ? { q: args.q } : {}),
            ...(args.type ? { type: args.type } : {}),
            ...(args.rarity ? { rarity: args.rarity } : {}),
            ...(args.limit !== undefined ? { limit: args.limit } : {}),
            ...(args.cursor ? { cursor: args.cursor } : {}),
          },
          context.config.defaultCampaign,
        );
        return ok(`${page.items.length} item(s)${page.nextCursor ? ", more available" : ""}.`, {
          items: page.items,
          nextCursor: page.nextCursor,
        });
      }),
  );

  server.registerTool(
    "inventory_add",
    {
      title: "Add inventory",
      description: "Give an item to a character, increasing quantity and optionally equipping it.",
      inputSchema: inventoryAddInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "inventory_add", async () => {
        const inventory = await addInventory(context.db, args, context.config.defaultCampaign);
        return ok(`Added "${args.item}" to ${args.character}.`, { inventory });
      }),
  );

  server.registerTool(
    "inventory_remove",
    {
      title: "Remove inventory",
      description:
        "Remove an item from a character. Omit quantity to remove the whole stack; otherwise decrement it.",
      inputSchema: inventoryRemoveInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "inventory_remove", async () => {
        const inventory = await removeInventory(context.db, args, context.config.defaultCampaign);
        return ok(`Removed "${args.item}" from ${args.character}.`, { inventory });
      }),
  );

  server.registerTool(
    "inventory_list",
    {
      title: "List inventory",
      description: "Read a character's inventory with quantities, equipped state and notes.",
      inputSchema: z.object({
        campaign: referenceSchema.optional(),
        character: referenceSchema,
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "inventory_list", async () => {
        const campaign = await resolveCampaign(
          context.db,
          args.campaign,
          context.config.defaultCampaign,
        );
        const character = await resolveCharacter(context.db, campaign.id, args.character);
        const truncated: string[] = [];
        const inventory = await getCharacterInventory(context.db, character.id, truncated);
        return ok(`${character.name}: ${inventory.length} item stack(s).`, {
          character: character.name,
          inventory,
          ...(truncated.length > 0 ? { truncated } : {}),
        });
      }),
  );
}
