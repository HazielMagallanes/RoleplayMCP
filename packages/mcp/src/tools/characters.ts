import {
  MAX_SEARCH_QUERY_LENGTH,
  characterCreateInputSchema,
  characterUpdateInputSchema,
  referenceSchema,
} from "@roleplay/contracts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  createCharacter,
  getCharacterById,
  listCharacters,
  resolveCampaign,
  updateCharacter,
  type CharacterDetailView,
} from "@roleplay/core";
import { z } from "zod";
import type { ToolContext } from "../context.js";
import { guarded, ok } from "./helpers.js";

function imageAction(character: CharacterDetailView) {
  if (character.imageUrl) {
    return { status: "assigned" as const, imageUrl: character.imageUrl };
  }
  if (character.role === "pc") {
    return {
      status: "placeholder_pc" as const,
      note: "Player characters keep the interrogation placeholder until the user uploads a portrait in the web UI. Do not attach an image.",
    };
  }
  const queryParts = [
    character.name,
    character.summary ?? "",
    character.appearance ?? "",
    "character portrait art, no text",
  ].filter(Boolean);
  return {
    status: "missing" as const,
    suggestedQuery: queryParts.join(", "),
    attachWith: "image_attach",
    note: "Use your web/image search tool to find a suitable image, verify it matches, then call image_attach with entityType='character', the entity name/id, imageUrl, sourceUrl and credit. If search fails, leave the placeholder.",
  };
}

function characterResult(character: CharacterDetailView, verb: string) {
  const action = imageAction(character);
  return ok(
    `${verb} ${character.role === "pc" ? "PC" : "NPC"} "${character.name}" (${character.id}).${
      action.status === "missing" ? " Image is missing: search and attach one." : ""
    }`,
    { character, imageAction: action },
  );
}

export function registerCharacterTools(server: McpServer, context: ToolContext): void {
  server.registerTool(
    "character_create",
    {
      title: "Create character",
      description:
        "Create a PC or NPC. NPCs without art should get an image via the agent's image search + image_attach. PCs keep the interrogation placeholder until the user uploads.",
      inputSchema: characterCreateInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "character_create", async () => {
        const character = await createCharacter(context.db, args, context.config.defaultCampaign);
        return characterResult(character, "Created");
      }),
  );

  server.registerTool(
    "character_get",
    {
      title: "Get character sheet",
      description:
        "Read a full character sheet: bio, stats, skills, inventory, factions, relationships and recent shared history.",
      inputSchema: z.object({
        campaign: referenceSchema.optional(),
        character: referenceSchema.describe("Character name or id"),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "character_get", async () => {
        const campaign = await resolveCampaign(
          context.db,
          args.campaign,
          context.config.defaultCampaign,
        );
        const character = await getCharacterById(context.db, campaign.id, args.character);
        return characterResult(character, "Loaded");
      }),
  );

  server.registerTool(
    "character_update",
    {
      title: "Update character",
      description:
        "Update a character's bio, status, aliases, tags, importance or role. Does not attach images; use image_attach.",
      inputSchema: characterUpdateInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "character_update", async () => {
        const character = await updateCharacter(context.db, args, context.config.defaultCampaign);
        return characterResult(character, "Updated");
      }),
  );

  server.registerTool(
    "character_list",
    {
      title: "List characters",
      description: "List PCs and NPCs compactly, with filters. Use character_get for a full sheet.",
      inputSchema: z.object({
        campaign: referenceSchema.optional(),
        role: z.enum(["pc", "npc"]).optional(),
        status: z.string().optional(),
        q: z.string().max(MAX_SEARCH_QUERY_LENGTH).optional(),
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
      guarded(context.logger, "character_list", async () => {
        const page = await listCharacters(context.db, args, context.config.defaultCampaign);
        return ok(
          `${page.items.length} character(s)${page.nextCursor ? ", more available" : ""}.`,
          page,
        );
      }),
  );
}
