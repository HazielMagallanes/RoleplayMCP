import {
  MAX_SEARCH_QUERY_LENGTH,
  factionCreateInputSchema,
  factionMemberSetInputSchema,
  factionRelationSetInputSchema,
  factionReputationSetInputSchema,
  factionUpdateInputSchema,
  referenceSchema,
} from "@roleplay/contracts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  createFaction,
  getFactionById,
  getFactionEvents,
  listFactionPage,
  resolveCampaign,
  setFactionMember,
  setFactionRelation,
  setFactionReputation,
  updateFaction,
} from "@roleplay/core";
import { z } from "zod";
import type { ToolContext } from "../context.js";
import { guarded, ok } from "./helpers.js";

export function registerFactionTools(server: McpServer, context: ToolContext): void {
  server.registerTool(
    "faction_create",
    {
      title: "Create faction",
      description:
        "Create a world faction with ideology, goals, current agenda, resources, headquarters, status, influence and emblem. New factions should get an emblem via image search + image_attach.",
      inputSchema: factionCreateInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "faction_create", async () => {
        const faction = await createFaction(context.db, args, context.config.defaultCampaign);
        return ok(`Created faction "${faction.name}". Emblem is missing: search and attach one.`, {
          faction,
          imageAction: {
            status: "missing",
            suggestedQuery: `${faction.name}, faction emblem, symbol, heraldry, no text`,
            attachWith: "image_attach",
          },
        });
      }),
  );

  server.registerTool(
    "faction_update",
    {
      title: "Update faction",
      description:
        "Update a faction's lore, goals, agenda, resources, status, influence, tags or emblem icon.",
      inputSchema: factionUpdateInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "faction_update", async () => {
        const faction = await updateFaction(context.db, args, context.config.defaultCampaign);
        return ok(`Updated faction "${faction.name}".`, faction);
      }),
  );

  server.registerTool(
    "faction_get",
    {
      title: "Get faction",
      description:
        "Read a faction's full sheet: goals, agenda, members, relations, reputation toward characters and recent related events.",
      inputSchema: z.object({
        campaign: referenceSchema.optional(),
        faction: referenceSchema,
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "faction_get", async () => {
        const campaign = await resolveCampaign(
          context.db,
          args.campaign,
          context.config.defaultCampaign,
        );
        const faction = await getFactionById(context.db, campaign.id, args.faction);
        const events = await getFactionEvents(context.db, campaign.id, faction.id, 10);
        return ok(`Loaded faction "${faction.name}".`, { faction, events });
      }),
  );

  server.registerTool(
    "faction_list",
    {
      title: "List factions",
      description:
        "List factions compactly with status, influence, standing toward the default PC and member count.",
      inputSchema: z.object({
        campaign: referenceSchema.optional(),
        q: z.string().max(MAX_SEARCH_QUERY_LENGTH).optional(),
        status: z.string().optional(),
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
      guarded(context.logger, "faction_list", async () => {
        const page = await listFactionPage(
          context.db,
          {
            ...(args.campaign ? { campaign: args.campaign } : {}),
            ...(args.q ? { q: args.q } : {}),
            ...(args.status ? { status: args.status } : {}),
            ...(args.limit !== undefined ? { limit: args.limit } : {}),
            ...(args.cursor ? { cursor: args.cursor } : {}),
          },
          context.config.defaultCampaign,
        );
        return ok(`${page.items.length} faction(s)${page.nextCursor ? ", more available" : ""}.`, {
          factions: page.items,
          nextCursor: page.nextCursor,
        });
      }),
  );

  server.registerTool(
    "faction_member_set",
    {
      title: "Set faction member",
      description:
        "Set a character's faction membership, rank/title and active/former status. Upserts; use status='former' instead of deleting history.",
      inputSchema: factionMemberSetInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "faction_member_set", async () => {
        const member = await setFactionMember(context.db, args, context.config.defaultCampaign);
        return ok(
          `${member.characterName} is now ${member.status} in ${args.faction}${member.rank ? ` as ${member.rank}` : ""}.`,
          member,
        );
      }),
  );

  server.registerTool(
    "faction_relation_set",
    {
      title: "Set faction relation",
      description:
        "Create or update a directed faction-to-faction stance with kind, affinity and notes.",
      inputSchema: factionRelationSetInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "faction_relation_set", async () => {
        const relation = await setFactionRelation(context.db, args, context.config.defaultCampaign);
        return ok(
          `${relation.fromName} → ${relation.toName}: ${relation.kind} (${relation.affinity}).`,
          relation,
        );
      }),
  );

  server.registerTool(
    "faction_reputation_set",
    {
      title: "Set faction reputation",
      description:
        "Set or update a faction's standing toward a character (especially the PC), with an optional title and notes.",
      inputSchema: factionReputationSetInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "faction_reputation_set", async () => {
        const reputation = await setFactionReputation(
          context.db,
          args,
          context.config.defaultCampaign,
        );
        return ok(
          `${reputation.characterName} → ${args.faction}: ${reputation.standing}.`,
          reputation,
        );
      }),
  );
}
