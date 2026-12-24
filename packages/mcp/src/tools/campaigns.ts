import {
  campaignCreateInputSchema,
  campaignUpdateInputSchema,
  paletteSchema,
  referenceSchema,
  worldTimeSetInputSchema,
} from "@roleplay/contracts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  createCampaign,
  getCampaignContext,
  listCampaigns,
  setCampaignTheme,
  updateCampaign,
  setWorldTime,
} from "@roleplay/core";
import { z } from "zod";
import type { ToolContext } from "../context.js";
import { guarded, ok } from "./helpers.js";

export function registerCampaignTools(server: McpServer, context: ToolContext): void {
  server.registerTool(
    "campaign_create",
    {
      title: "Create campaign",
      description:
        "Create a new roleplay campaign with setting, premise, in-world time and an optional theme palette.",
      inputSchema: campaignCreateInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "campaign_create", async () => {
        const campaign = await createCampaign(context.db, args);
        return ok(`Created campaign "${campaign.name}" (${campaign.slug}).`, campaign);
      }),
  );

  server.registerTool(
    "campaign_list",
    {
      title: "List campaigns",
      description:
        "List available campaigns with their current in-world date and last played time.",
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    () =>
      guarded(context.logger, "campaign_list", async () => {
        const truncated: string[] = [];
        const campaigns = await listCampaigns(context.db, truncated);
        return ok(`${campaigns.length} campaign(s).`, {
          campaigns,
          ...(truncated.length > 0 ? { truncated } : {}),
        });
      }),
  );

  server.registerTool(
    "campaign_update",
    {
      title: "Update campaign",
      description:
        "Update campaign metadata, premise, world date or the rolling story summary. Use story_so_far for a compact rolling recap, not an endless log.",
      inputSchema: campaignUpdateInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "campaign_update", async () => {
        const campaign = await updateCampaign(context.db, args, context.config.defaultCampaign);
        return ok(`Updated campaign "${campaign.name}".`, campaign);
      }),
  );

  server.registerTool(
    "campaign_context",
    {
      title: "Campaign context",
      description:
        "Load the session context: campaign, in-world date, world sections, player characters, key NPCs, factions, recent scenes, latest turn and counts. Call this at session start.",
      inputSchema: z.object({
        campaign: z
          .string()
          .optional()
          .describe("Campaign slug, name or id; defaults to the configured campaign"),
        recentEvents: z.number().int().min(0).max(50).optional(),
        includeFactions: z.boolean().optional(),
        includePcs: z.boolean().optional(),
        includeKeyNpcs: z.boolean().optional(),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "campaign_context", async () => {
        const campaignContext = await getCampaignContext(
          context.db,
          args.campaign,
          context.config.defaultCampaign,
          {
            ...(args.recentEvents !== undefined ? { recentEvents: args.recentEvents } : {}),
            ...(args.includeFactions !== undefined
              ? { includeFactions: args.includeFactions }
              : {}),
            ...(args.includePcs !== undefined ? { includePcs: args.includePcs } : {}),
            ...(args.includeKeyNpcs !== undefined ? { includeKeyNpcs: args.includeKeyNpcs } : {}),
          },
        );
        const date = campaignContext.campaign.worldDateLabel ?? "undated";
        const year = campaignContext.campaign.worldYear
          ? ` (year ${campaignContext.campaign.worldYear})`
          : "";
        const truncated = campaignContext.truncated?.length
          ? ` Shortened: ${campaignContext.truncated.join(", ")}.`
          : "";
        return ok(
          `Context for "${campaignContext.campaign.name}", ${date}${year}. ${campaignContext.recentEvents.length} recent scene(s).${truncated}`,
          campaignContext,
        );
      }),
  );

  server.registerTool(
    "campaign_set_theme",
    {
      title: "Set campaign theme",
      description:
        "Set the campaign's visual palette. Use presets when possible; custom colors are validated for accessible contrast. Use sparingly when the campaign mood calls for it.",
      inputSchema: z.object({
        campaign: referenceSchema.optional(),
        theme: paletteSchema.partial(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "campaign_set_theme", async () => {
        const campaign = await setCampaignTheme(
          context.db,
          { ...(args.campaign ? { campaign: args.campaign } : {}), theme: args.theme },
          context.config.defaultCampaign,
        );
        return ok(`Applied palette "${campaign.theme.preset}" to "${campaign.name}".`, campaign);
      }),
  );

  server.registerTool(
    "world_time_set",
    {
      title: "Set in-world time",
      description:
        "Set the campaign's current in-world year, date label and time of day. Use when time passes or a new day begins.",
      inputSchema: worldTimeSetInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "world_time_set", async () => {
        const campaign = await setWorldTime(context.db, args, context.config.defaultCampaign);
        return ok(
          `In-world time: ${campaign.worldDateLabel ?? "undated"}${campaign.worldYear ? `, year ${campaign.worldYear}` : ""}${campaign.worldTimeOfDay ? `, ${campaign.worldTimeOfDay}` : ""}.`,
          campaign,
        );
      }),
  );
}
